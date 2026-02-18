import { getNetworkConfig } from '../utils';
import { FUNDS_STATUS, SPEND_TYPE } from '@prisma/client';
import { prisma } from '../extensions';
import { Address } from '@hashstackdev/itachi-sdk';
import { L1EventProcessor, L2EventProcessor } from '../Events/index';

export class FundRecoveryManager {
  readonly l2EventProcessor: L2EventProcessor;
  readonly l1EventProcessor: L1EventProcessor;
  readonly prisma;

  constructor(_l1EventProcessor: L1EventProcessor, _l2EventProcessor: L2EventProcessor) {
    this.l2EventProcessor = _l2EventProcessor;
    this.l1EventProcessor = _l1EventProcessor;
    this.prisma = prisma;
  }

  async recoverFunds() {
    await this.deposit__L2Bridge();
    // await this.deposit__L1Bridge();
    // await this.deposit__L1DAPP();
    await this.withdraw__L2Bridge();
    // await this.withdraw__UserWallet();
  }

  private async deposit__L2Bridge() {
    // `deposit_funds_to_l1()` vault factory call fails!! -> Funds are in strategy vault
    console.log('>>>> [Funds Recovery] : deposit__L2Bridge\n');
    const savedTx = await this.prisma.l2DepositWithdrawEventsLedger.findLedgerMany({
      where: {
        chainId: getNetworkConfig().CHAIN_ID,
        spendType: SPEND_TYPE.DEPOSIT,
        fundStatus: FUNDS_STATUS.L2VAULT,
      },
      select: {
        l2tokenAddress: true,
      },
    });
    const uniqueL2TokenAddresses = Array.from(new Set(savedTx.map(tx => tx.l2tokenAddress)));
    console.log('>>>> uniqueL2TokenAddresses: ', uniqueL2TokenAddresses);

    for (const l2_token_address of uniqueL2TokenAddresses) {
      await this.l2EventProcessor.checkForDepositBatchAndProcessIt(new Address(l2_token_address));
    }
  }

  private async deposit__L1Bridge() {
    // bridge transfer L2-> L1 fails!! -> Funds are in vault Factory
    console.log('>>>> [Funds Recovery] : deposit__L1Bridge\n');
    const savedTx = await this.prisma.l2tol1DepositBatch.findLedgerMany({
      where: {
        fundStatus: FUNDS_STATUS.BRIDGE_FAILED,
      },
      select: {
        l1tokenAddress: true,
        assets: true,
      },
    });

    for (const tx of savedTx) {
      // TODO? change in vault. How to withdraw funds from vault factory in case bridge fails
      console.log(`>>>> ${tx.assets.toWeiString()} value of token ${tx.l1tokenAddress} is stored in vault factory!!`);
    }
  }

  private async deposit__L1DAPP() {
    // deposit to L1 DAPP fails!! -> Funds are in L1 EOA
    // if funds are on L1 Starkgate bridge, they will be withdrawn by L2ToL1BatchMonitor.
    console.log('>>>> [Funds Recovery] : deposit__L1DAPP\n');
    const l1TokenAddresses = getNetworkConfig().STARKGATE.map(token => token.l1_token_address);
    console.log('>>>> l1TokenAddresses: ', l1TokenAddresses);

    for (const l1_token_address of l1TokenAddresses) {
      await this.l1EventProcessor.depositFromEOA(l1_token_address);
    }
  }

  private async withdraw__L2Bridge() {
    // withdraw to L2 bridge fails!! -> Funds are in :
    // 1. L1 STRATEGY
    // 2. L1 EOA
    // 3. L1 BRIDGE but batch update to vault factory missing
    console.log('>>>> [Funds Recovery] : withdraw__L2Bridge\n');
    const strategyVaultAddresses = getNetworkConfig().L2_STRATEGY_VAULT.flatMap(strategy =>
      Object.values(strategy).flatMap(vaultArray => vaultArray.map(vault => vault.vaultAddress)),
    );
    console.log('>>>> strategyVaultAddresses: ', strategyVaultAddresses);

    for (const strategyVaultAddress of strategyVaultAddresses) {
      await this.l2EventProcessor.checkForWithdrawBatchAndProcessIt(new Address(strategyVaultAddress));
    }
  }

  private async withdraw__UserWallet() {
    // withdraw to user wallet fails!! -> Funds are in Vault Factory
    console.log('>>>> [Funds Recovery] : withdraw__UserWallet\n');
    const pendingWithdrawalBatch = await this.prisma.l1tol2WithdrawBatch.findMany({
      where: {
        fundStatus: FUNDS_STATUS.L2VAULT,
      },
      select: {
        l1tokenAddress: true,
        l2tokenAddress: true,
        batchId: true,
      },
    });
    console.log('>>>> pendingWithdrawalBatch: ', pendingWithdrawalBatch);

    for (const tx of pendingWithdrawalBatch) {
      await this.l2EventProcessor.processPendingUnclaimedTransaction(getNetworkConfig().CHAIN_ID, tx.l2tokenAddress, tx.l1tokenAddress, tx.batchId);
    }
  }
}
