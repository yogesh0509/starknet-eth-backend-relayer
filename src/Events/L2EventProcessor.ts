import { FUNDS_STATUS, SPEND_TYPE } from '@prisma/client';
import { Address, MyBigNumber } from '@hashstackdev/itachi-sdk';
import { cairo, Call } from 'starknet';
import { Starkgate, StrategyVault, VaultFactory } from '../ContractServices/index';
import { AAVE, Compound } from '../strategy/index';
import CONFIG from '../constants';
import { getDetailsFromStrategyVaultAddress } from '../utils';
import { prisma } from '../extensions';
import { getDiscordInstance } from '../index';
import { STRATEGY } from '../relayer.enum';
import Discord from '../monitor/Discord';

export class L2EventProcessor {
  readonly aave: AAVE;
  readonly compound: Compound;
  readonly bridge: Starkgate;
  readonly prisma;
  readonly VAULT_FACTORY_ADDRESS: Address;
  readonly myVault: VaultFactory;
  readonly discord: Discord;

  constructor(aave: AAVE) {
    this.aave = aave;
    this.compound = new Compound();
    this.bridge = Starkgate.getInstance();
    this.prisma = prisma;
    this.discord = getDiscordInstance();
    this.VAULT_FACTORY_ADDRESS = new Address(CONFIG[process.env.NETWORK as keyof typeof CONFIG].VAULT_FACTORY_ADDRESS);
    this.myVault = VaultFactory.getInstance(this.VAULT_FACTORY_ADDRESS.address);
  }

  async checkForDepositBatchAndProcessIt(l2tokenAddress: Address) {
    try {
      const pendingDepositBatch = await this.prisma.l2DepositWithdrawEventsLedger.findLedgerMany({
        where: {
          chainId: this.getNetworkConfig().CHAIN_ID.toString(),
          l2tokenAddress: l2tokenAddress.address,
          spendType: SPEND_TYPE.DEPOSIT,
          fundStatus: FUNDS_STATUS.L2VAULT,
        },
        select: {
          assets: true,
          strategyVaultAddress: true,
        },
      });

      if (pendingDepositBatch.length > 0) {
        const strategyVaultAddress = new Address(pendingDepositBatch[0].strategyVaultAddress);
        const details = getDetailsFromStrategyVaultAddress(strategyVaultAddress);

        if (!details) {
          console.log('>>>> No strategy vault details found for address:', strategyVaultAddress);
          return;
        }

        const { l1_token_address, l2_token_address, l1_bridge_address, tokenSymbol, decimals, depositThreshold } = details;
        const totalAssets = pendingDepositBatch.reduce(
          (sum, record) => sum.plus(record.assets ?? new MyBigNumber(0, decimals)),
          new MyBigNumber(0, decimals),
        );

        console.log('>>>> Total deposit assets calculated: ', totalAssets);

        if (totalAssets.isEqualTo(0)) {
          return;
        }

        if (totalAssets.isGreaterThan(depositThreshold) || (await this.IsDepositLastBatchTimeGreaterThan5hr(l2tokenAddress))) {
          console.log('🚧 Processing stored tx!!');
          const vaultAddressesSet: Set<string> = new Set(pendingDepositBatch.map(batch => batch.strategyVaultAddress));
          const vaultAddresses: string[] = Array.from(vaultAddressesSet);

          try {
            const txHash = await this.myVault.deposit_funds_to_l1(
              vaultAddresses,
              0, // STARKGATE BRIDGE
              this.getNetworkConfig().L1_EOA_WALLET_ADDRESS,
            );

            if (!txHash) {
              return;
            }

            const saveResult = await this.prisma.l2tol1DepositBatch.createLedger({
              data: {
                assets: totalAssets,
                assetName: tokenSymbol,
                l1tokenAddress: l1_token_address,
                l2tokenAddress: l2_token_address.address,
                l1BridgeAddress: l1_bridge_address,
                batchId: -1,
                blockNumber: 0,
                txnHash: txHash,
                fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
              },
            });

            console.log('✅ Funds transferred to L1:', saveResult);

            await Promise.all(
              pendingDepositBatch.map(async user => {
                await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
                  where: {
                    chainId: this.getNetworkConfig().CHAIN_ID.toString(),
                    l2tokenAddress: l2tokenAddress.address,
                    spendType: SPEND_TYPE.DEPOSIT,
                    fundStatus: FUNDS_STATUS.L2VAULT,
                    strategyVaultAddress: user.strategyVaultAddress,
                  },
                  data: {
                    fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
                  },
                });
              }),
            );
          } catch (err) {
            console.error(err);
            this.discord.fatalError(this.checkForDepositBatchAndProcessIt.name, err);
          }
        } else {
          console.log('>>>> Deposit amount is less than the threshold Amount !!', { totalAssets, depositThreshold });
        }
      }
    } catch (e) {
      console.error('Error in checkForDepositBatchAndProcessIt', e);
      this.discord.fatalError(this.checkForDepositBatchAndProcessIt.name, e);
    }
  }

  async checkForWithdrawBatchAndProcessIt(strategyVaultAddress: Address) {
    try {
      const details = getDetailsFromStrategyVaultAddress(strategyVaultAddress);
      if (!details) {
        console.log('>>>> No strategy vault details found for address:', strategyVaultAddress);
        return;
      }

      const myStrategyVault = new StrategyVault(strategyVaultAddress.address);
      const batchId = await myStrategyVault.get_batch_id();
      const withdrawBatchResult = await myStrategyVault.get_withdrawal_batch(batchId);

      if (withdrawBatchResult.processed === 1) {
        console.log('>>>> Batch already processed!! Returning....');
        return;
      }

      const { tokenSymbol, dappName, decimals, l1_token_address, l2_token_address, l1_bridge_address, l2_bridge_address, withdrawThreshold } =
        details;
      const clientWithdrawPendingRequestAmount = MyBigNumber.fromWei(withdrawBatchResult.total_assets, decimals);

      let strategyL1Address = '';
      console.log('>>>> Total withdraw assets calculated: ', clientWithdrawPendingRequestAmount);

      switch (dappName) {
        case STRATEGY.AAVE:
          const { aTokenBalance } = await this.aave.getBalance(tokenSymbol);
          if (clientWithdrawPendingRequestAmount.isGreaterThan(aTokenBalance)) {
            console.log(
              '>>>> Withdraw amount is more than amount deposited on L1 strategy. Waiting for deposit bridge transactions to be completed!!',
            );
            return;
          }
          strategyL1Address = this.aave.getL1StrategyAddress(tokenSymbol);
          break;

        case STRATEGY.COMPOUND:
          const { tokenBalance } = await this.compound.getBalance(tokenSymbol);
          if (clientWithdrawPendingRequestAmount.isGreaterThan(tokenBalance)) {
            console.log(
              '>>>> Withdraw amount is more than amount deposited on L1 strategy. Waiting for deposit bridge transactions to be completed!!',
            );
            return;
          }
          strategyL1Address = this.compound.getL1StrategyAddress(tokenSymbol);
          break;

        default:
          console.log('>>>> No dapp found!!\n Withdraw reverted');
          return;
      }

      if (!(await this.shouldProceedWithWithdrawal(clientWithdrawPendingRequestAmount, withdrawThreshold, batchId, strategyL1Address))) {
        return;
      }

      console.log('🚧 Initiating Withdrawal!!');

      const ifWithdrawalPending = await this.checkUserLedgerState(
        l2_token_address,
        l1_token_address,
        strategyVaultAddress,
        batchId,
        FUNDS_STATUS.DEPOSITED_ON_L1_STRATEGY,
      );

      switch (dappName) {
        case STRATEGY.AAVE:
          if (ifWithdrawalPending) {
            // if funds already withdrawn from dapp but err occured -> skip withdrawal and send batch
            await this.aave.withdraw(l1_token_address, clientWithdrawPendingRequestAmount, batchId);
          }
          break;

        case STRATEGY.COMPOUND:
          if (ifWithdrawalPending) {
            await this.compound.withdraw(l1_token_address, clientWithdrawPendingRequestAmount, batchId);
          }
          break;

        default:
          console.log('>>>> No dapp found!!\n Withdraw reverted');
          return;
      }

      // update state to L1VAULT if withdrawal was pending!!;
      if (ifWithdrawalPending) {
        await this.updateUserLedgerState(
          l2_token_address,
          l1_token_address,
          strategyVaultAddress,
          batchId,
          FUNDS_STATUS.DEPOSITED_ON_L1_STRATEGY,
          FUNDS_STATUS.L1VAULT,
        );
      }

      // deposit funds to L2 via BRIDGE
      if (await this.checkUserLedgerState(l2_token_address, l1_token_address, strategyVaultAddress, batchId, FUNDS_STATUS.L1VAULT)) {
        console.log('🚧 Initiating Bridge Funds transfer to L2!!');

        const txReceipt = await this.bridge.bridgeUserWithdrawal(
          l1_bridge_address,
          l1_token_address,
          BigInt(clientWithdrawPendingRequestAmount.toWeiString()),
          batchId,
          strategyL1Address,
        );

        if (txReceipt) {
          const saveResult = await this.prisma.l1tol2WithdrawBatch.create({
            data: {
              assets: clientWithdrawPendingRequestAmount.toWeiString(),
              assetName: tokenSymbol,
              strategyAddress: strategyL1Address,
              l1tokenAddress: l1_token_address,
              l2tokenAddress: l2_token_address.address,
              l2BridgeAddress: l2_bridge_address.address,
              batchId: batchId,
              blockNumber: txReceipt?.blockNumber,
              txnHash: txReceipt?.hash,
              fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
            },
          });
          console.log('✅ Funds transferred to L2!');
          console.log(saveResult);
        }

        await this.updateUserLedgerState(
          l2_token_address,
          l1_token_address,
          strategyVaultAddress,
          batchId,
          FUNDS_STATUS.L1VAULT,
          FUNDS_STATUS.BRIDGE_INITIATED,
        );
      }

      // update batch value on vault factory
      await this.myVault.withdrawal_batch_sent(this.getNetworkConfig().CHAIN_ID, strategyL1Address, cairo.uint256(batchId));

      console.log('✅ Updated batch ID!! ');
    } catch (e) {
      console.error('Error in checkForWithdrawBatchAndProcessIt', e);
      this.discord.fatalError(this.checkForWithdrawBatchAndProcessIt.name, e);
    }
  }

  async processPendingUnclaimedTransaction(chainId: string, l2tokenAddress: string, l1tokenAddress: string, batchId: number) {
    const allUsers = await this.prisma.l2DepositWithdrawEventsLedger.findMany({
      where: {
        chainId,
        l2tokenAddress,
        l1tokenAddress,
        batchId,
        spendType: SPEND_TYPE.WITHDRAWAL,
        fundStatus: {
          in: [FUNDS_STATUS.L2VAULT, FUNDS_STATUS.WITHDRAWAL_CLAIM_FAILED],
        },
      },
      select: {
        receiverAddress: true,
        strategyAddress: true,
        batchId: true,
        shares: true,
        assets: true,
      },
    });

    if (allUsers.length === 0) {
      console.log('>>>> No pending unclaimed transactions found.');
      return;
    }

    try {
      const contractWithdrawSettlementCalls: Call[] = await Promise.all(
        allUsers.map(tx =>
          this.myVault.claim_withdrawal(
            this.getNetworkConfig().CHAIN_ID,
            tx.strategyAddress,
            tx.receiverAddress,
            cairo.uint256(tx.batchId),
            cairo.uint256(tx.shares),
            cairo.uint256(tx.assets),
          ),
        ),
      );

      await this.myVault.execute_multi_call_utils(contractWithdrawSettlementCalls);
      console.log('>>>> User withdrawal funds have been transferred!!');

      await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
        where: {
          chainId: this.getNetworkConfig().CHAIN_ID,
          l2tokenAddress: l2tokenAddress,
          l1tokenAddress: l1tokenAddress,
          batchId: batchId,
          spendType: SPEND_TYPE.WITHDRAWAL,
          fundStatus: FUNDS_STATUS.L2VAULT,
        },
        data: {
          fundStatus: FUNDS_STATUS.WITHDRAWAL_COMPLETED,
        },
      });
    } catch (e) {
      await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
        where: {
          chainId,
          l2tokenAddress,
          l1tokenAddress,
          batchId,
          spendType: SPEND_TYPE.WITHDRAWAL,
          fundStatus: FUNDS_STATUS.L2VAULT,
        },
        data: {
          fundStatus: FUNDS_STATUS.WITHDRAWAL_CLAIM_FAILED,
        },
      });
      console.error('Error processing unclaimed transactions:', e);
      this.discord.fatalError(this.processPendingUnclaimedTransaction.name, e);
    }
  }

  private async checkUserLedgerState(
    l2_token_address: Address,
    l1_token_address: string,
    strategyVaultAddress: Address,
    batchId: number,
    FROM_STATE: FUNDS_STATUS,
  ) {
    const users = await this.prisma.l2DepositWithdrawEventsLedger.findMany({
      where: {
        chainId: this.getNetworkConfig().CHAIN_ID.toString(),
        l2tokenAddress: l2_token_address.address,
        l1tokenAddress: l1_token_address,
        spendType: SPEND_TYPE.WITHDRAWAL,
        fundStatus: FROM_STATE,
        strategyVaultAddress: strategyVaultAddress.address,
        batchId: batchId,
      },
    });

    return users.length > 0 ? true : false;
  }

  private async updateUserLedgerState(
    l2_token_address: Address,
    l1_token_address: string,
    strategyVaultAddress: Address,
    batchId: number,
    FROM_STATE: FUNDS_STATUS,
    TO_STATE: FUNDS_STATUS,
  ) {
    await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
      where: {
        chainId: this.getNetworkConfig().CHAIN_ID.toString(),
        l2tokenAddress: l2_token_address.address,
        l1tokenAddress: l1_token_address,
        spendType: SPEND_TYPE.WITHDRAWAL,
        fundStatus: FROM_STATE,
        strategyVaultAddress: strategyVaultAddress.address,
        batchId: batchId,
      },
      data: {
        fundStatus: TO_STATE,
      },
    });
  }

  private getNetworkConfig() {
    return CONFIG[process.env.NETWORK as keyof typeof CONFIG];
  }

  private async IsDepositLastBatchTimeGreaterThan5hr(l2tokenAddress: Address) {
    const record = await this.prisma.l2tol1DepositBatch.findLedgerMany({
      where: {
        l2tokenAddress: l2tokenAddress.address,
      },
      select: {
        createdon: true,
      },
      orderBy: {
        createdon: 'desc',
      },
    });

    if (record.length > 0 && record[0].createdon) {
      const now = new Date();
      const elapsedHours = (now.getTime() - record[0].createdon.getTime()) / (1000 * 60 * 60);
      return elapsedHours >= 5;
    }

    return false;
  }

  private async IsWithdrawLastBatchTimeGreaterThan5hr(batchId: number, strategyAddress: string) {
    if (batchId === 0) {
      return false;
    }
    const record = await this.prisma.l1tol2WithdrawBatch.findLedgerUnique({
      where: {
        batchId_strategyAddress: {
          batchId: batchId - 1,
          strategyAddress,
        },
      },
      select: {
        createdon: true,
      },
    });

    if (!record || !record.createdon) {
      return false;
    }

    const now = new Date();
    const elapsedHours = (now.getTime() - record?.createdon.getTime()) / (1000 * 60 * 60);
    return elapsedHours >= 5;
  }

  private async getUniqueReceivers(batchId: number) {
    const result = await prisma.l2DepositWithdrawEventsLedger.findMany({
      where: {
        batchId,
      },
      select: {
        receiverAddress: true,
      },
    });

    const uniqueReceiverAddresses = Array.from(new Set(result.map(item => item.receiverAddress)));
    return uniqueReceiverAddresses.length;
  }

  private async shouldProceedWithWithdrawal(
    clientWithdrawPendingRequestAmount: MyBigNumber,
    withdrawThreshold: number,
    batchId: number,
    strategyL1Address: string,
  ): Promise<boolean> {
    if (clientWithdrawPendingRequestAmount.isLessThanOrEqualTo(0)) {
      return false;
    }

    // Priority 1: Time check (highest priority)
    const isOlderThan5Hours = await this.IsWithdrawLastBatchTimeGreaterThan5hr(batchId, strategyL1Address);
    if (isOlderThan5Hours) {
      console.log('>>>> Batch is older than 5 hours, proceeding regardless of amount');
      return true;
    }

    // Priority 2: User count check
    const uniqueReceiverCount = await this.getUniqueReceivers(batchId);
    if (uniqueReceiverCount >= 10) {
      console.log('>>>> More than 10 unique receivers, proceeding regardless of amount');
      return true;
    }

    // Priority 3: Amount check (lowest priority)
    const isAmountSufficient = clientWithdrawPendingRequestAmount.isGreaterThanOrEqualTo(withdrawThreshold);
    if (!isAmountSufficient) {
      console.log('>>>> Withdraw amount is less than the threshold and no other conditions met. No action taken.');
      return false;
    }

    return true;
  }
}
