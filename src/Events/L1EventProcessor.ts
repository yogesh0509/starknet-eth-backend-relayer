// ? ======================================
// ? L1 Event Processors
// ? ======================================

require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { Contract, getAddress } from 'ethers6';
import { FUNDS_STATUS, SPEND_TYPE } from '@prisma/client';
import { convertDecimalToAddress, getDetailsFromStrategyVaultAddress, getNetworkConfig, getTokenDecimalsFromL1Address } from '../utils';
import { AAVE, Compound } from '../strategy';
import CONFIG from '../constants/index';
import StarknetMessagingABI from '../abi/L1/StarknetMessaging.json';
import { Address, MyBigNumber } from '@hashstackdev/itachi-sdk';
import { EthereumContractService } from '../ContractServices/index';
import { prisma } from '../extensions';
import { STRATEGY } from '../relayer.enum';
import { getDiscordInstance } from '../index';
import Discord from '../monitor/Discord';

/**
 * @class L1EventProcessor
 */
export class L1EventProcessor extends EthereumContractService {
  readonly BridgeContract: Contract;
  readonly aave: AAVE;
  readonly compound: Compound;
  readonly prisma;
  readonly discord: Discord;

  constructor(aave: AAVE) {
    super();
    console.log('>>>> [EventService] : Event Monitoring Service Ethereum(L1) init 🟢');

    this.BridgeContract = new Contract(getNetworkConfig().STARKGATE_CORE_ADDRESS, StarknetMessagingABI, this.providerL1);
    this.aave = aave;
    this.compound = new Compound();
    this.prisma = prisma;
    this.discord = getDiscordInstance();
  }

  monitorL1Events = async () => {
    try {
      this.providerL1.once('block', () => {
        // Message received on L1 from the Starkgate bridge :
        this.BridgeContract.on('ConsumedMessageToL1', async (fromAddress, toAddress, payload) => {
          if (convertDecimalToAddress(payload[1]) !== getAddress(this.signerL1.address)) {
            return;
          }
          // fromAddress -> L2 bridge
          // toAddress   -> L1 bridge
          // payload[1]  -> receiverAddress of L1
          // payload[2]  -> token address
          // payload[3]  -> amount

          try {
            console.log('✅ FUNDS DEPOSITED ON L1 Relater Wallet!!');

            const l1tokenAddress = convertDecimalToAddress(payload[2]);
            const tokenDecimals = getTokenDecimalsFromL1Address(l1tokenAddress);

            if (!tokenDecimals) {
              throw new Error(`Token decimals not found for token address: ${l1tokenAddress}`);
            }
            const amount = MyBigNumber.fromWei(payload[3], tokenDecimals);

            console.log('>>>> amount: ', amount);
            console.log('>>>> l1TokenAddress: ', l1tokenAddress);

            const tokenSymbol = CONFIG[process.env.NETWORK as keyof typeof CONFIG].STARKGATE.find(
              item => item.l1_token_address === l1tokenAddress,
            )?.symbol;

            console.log(`>>>> ${amount.toString()} ${tokenSymbol} transferred to L1 Relayer wallet [${this.signerL1.address}]`);

            // UPDATE RESTAKE STATUS TO L1Vault AND L2-> L1 DEPOSIT BATCH TO SUCCESS.

            await this.prisma.l2tol1DepositBatch.updateMany({
              where: {
                assets: amount.toWeiString(),
                l1tokenAddress: l1tokenAddress,
                batchId: -1,
                fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
              },
              data: {
                fundStatus: FUNDS_STATUS.L1VAULT,
              },
            });

            await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
              where: {
                l1tokenAddress: l1tokenAddress,
                fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
                batchId: -1,
                spendType: SPEND_TYPE.DEPOSIT,
              },
              data: {
                fundStatus: FUNDS_STATUS.L1VAULT,
              },
            });

            await this.depositFromEOA(l1tokenAddress);
          } catch (err) {
            console.error('Error processing L1 event:', err);
            await this.discord.fatalError('Error in monitorL1Events: ', err);
          }
        });
      });
    } catch (err) {
      console.error('Error in initializing L1 event monitoring:', err);
      await this.discord.fatalError('Error in initializing monitorL1Events: ', err);
    }
  };

  depositFromEOA = async (l1tokenAddress: string) => {
    try {
      const totalAmount: { [key: string]: MyBigNumber } = {};
      const depositPromises: any[] = [];
      const depositStrategies = [
        { key: STRATEGY.AAVE, method: this.aave.deposit.bind(this.aave) },
        { key: STRATEGY.COMPOUND, method: this.compound.deposit.bind(this.compound) },
        // add other strategy...
      ];

      const bridgedAssets = await this.prisma.l2DepositWithdrawEventsLedger.findMany({
        where: {
          l1tokenAddress: l1tokenAddress,
          fundStatus: FUNDS_STATUS.L1VAULT,
          batchId: -1,
          spendType: SPEND_TYPE.DEPOSIT,
        },
        select: {
          assets: true,
          l1tokenAddress: true,
          strategyVaultAddress: true,
          batchId: true,
        },
      });

      // TODO? -> test this condition

      // if (bridgedAssets) {
      //   const totalAmount: bigint = bridgedAssets.reduce((sum: any, tx) => sum + tx.assets, 0n);
      //   if (totalAmount.toString() !== amount.toWeiString()) {
      //     // throw new Error('Amount sent in the batch is not equal to events recorded during user deposit on L2!! ');
      //     console.log('Amount sent in the batch is not equal to events recorded during user deposit on L2!! ')
      //   }
      // }

      for (const tx of bridgedAssets) {
        const details = getDetailsFromStrategyVaultAddress(new Address(tx.strategyVaultAddress));
        if (details) {
          const { dappName, decimals } = details;
          const strategyKey = dappName as keyof typeof STRATEGY;
          if (!totalAmount[strategyKey]) {
            totalAmount[strategyKey] = MyBigNumber.fromWei(tx.assets, decimals);
          } else {
            totalAmount[strategyKey] = totalAmount[strategyKey].plus(MyBigNumber.fromWei(tx.assets, decimals));
          }
        }
      }

      for (const { key, method } of depositStrategies) {
        if (totalAmount[key]?.isGreaterThan(0)) {
          console.log(`>>>> Depositing to ${key}:`, totalAmount[key].toString());
          depositPromises.push(method(l1tokenAddress, totalAmount[key], -1));
        }
      }

      await Promise.all(depositPromises);
      console.log('>>>> All Funds deposited from relayer wallet to L1 dapps');

      // Update the ledger after successful deposits
      await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
        where: {
          l1tokenAddress: l1tokenAddress,
          fundStatus: FUNDS_STATUS.L1VAULT,
          batchId: -1,
          spendType: SPEND_TYPE.DEPOSIT,
        },
        data: {
          fundStatus: FUNDS_STATUS.DEPOSITED_ON_L1_STRATEGY,
        },
      });
    } catch (err) {
      console.error('Error in depositFromEOA:', err);
      await this.discord.fatalError('Error in depositFromEOA: ', err);
    }
  };
}

if (require.main === module) {
  // const L1eventProcessor = new L1EventProcessor();
  // L1eventProcessor.monitorL1Events();
}
