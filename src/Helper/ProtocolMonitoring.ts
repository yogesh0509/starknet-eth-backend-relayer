// =====================================================
// Protocol Monitoring Service
// =====================================================
// - Monitors the protocol for any missing state changes
// - runs every 1 hour
// =====================================================
require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { constants, hash } from 'starknet';
import { FUNDS_STATUS } from '@prisma/client';
import { getSepoiaDevConfig, IDevConfig } from '@hashstackdev/itachi-sdk';
import { prisma } from '../extensions';
import { EthereumContractService, Starkgate } from '../ContractServices/index';
import { getNetworkConfig, GLOBAL_L2_RELAYER_WALLET_PATH } from '../utils';
import { FundRecoveryManager } from './FundRecoveryManager';
import { getDiscordInstance } from '../index';
import Discord from '../monitor/Discord';
import bridgeABI from '../abi/L1/StarkgateBridge.abi.json';
import { L1EventProcessor, L2EventProcessor } from '../Events';
import { formatEther } from 'ethers6';

/**
 * @class ProtocolMonitoring
 * @description Monitoring the protocol for state changes.
 */
export default class ProtocolMonitoring extends EthereumContractService {
  readonly prisma;
  readonly ONE_HOUR = 60 * 60 * 1000;
  readonly config: IDevConfig;
  readonly fundRecoveryManager: FundRecoveryManager;
  readonly starkgate: Starkgate;
  private interval: NodeJS.Timeout | null = null;
  readonly discord: Discord;

  constructor(_l1EventProcessor: L1EventProcessor, _l2EventProcessor: L2EventProcessor) {
    super();
    this.prisma = prisma;
    this.config = getSepoiaDevConfig(GLOBAL_L2_RELAYER_WALLET_PATH);
    this.fundRecoveryManager = new FundRecoveryManager(_l1EventProcessor, _l2EventProcessor);
    this.starkgate = Starkgate.getInstance();
    this.discord = getDiscordInstance();
    console.log('>>>> [Monitoring] : Protocol Monitoring init 🟢');
    this.init();
  }

  /**
   * @function init
   * @description Initialize current batch by checking the latest batch processed from the database.
   */
  private async init() {
    // await this.fundRecoveryManager.recoverFunds();
  }

  /**
   * @function startMonitor
   * @description To start the protocol monitoring
   */
  public startMonitor() {
    this.interval = setInterval(this.runMonitors.bind(this), this.ONE_HOUR);
  }

  /**
   * @function stopMonitor
   * @description To stop the monitoring service
   */
  public stopMonitor() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
      console.log('Monitoring stopped... 👋');
    } else {
      console.log('>>>> Monitoring was not running...');
    }
  }

  /**
   * @function runMonitors
   * @description Call multiple monitoring functions at each interval
   */
  private async runMonitors() {
    console.log('>>>> Running all monitoring functions...');
    try {
      await this.L2ToL1BatchMonitor();
      // await this.L1ToL2BatchMonitor();
      await this.fundRecoveryManager.recoverFunds();
      await this.hasMinimumBalance();
    } catch (error) {
      console.error('Error in runMonitors: ', error);
      this.discord.fatalError(this.runMonitors.name, error);
    }
  }

  /**
   * Check if signer address has minimum required balance
   * @returns Promise with boolean indicating if balance meets minimum
   */
  async hasMinimumBalance() {
    const balanceWei = await this.providerL1.getBalance(this.signerL1.address);
    const balanceEth = formatEther(balanceWei);
    console.log(`>>>> [Balance] : Ξ${balanceEth} ETH`);

    if (parseFloat(balanceEth) <= parseFloat('0.015')) {
      const warning =
        '💡 Warning: Your wallet balance is less than 0.015 ETH. Ensure you have enough ETH to cover transaction fees to avoid failures.';
      console.error(warning);
      this.discord.warning('Low balance detected', { balance: balanceEth, threshold: '0.015 ETH' }, new Error(warning));
    }

    if (parseFloat(balanceEth) <= parseFloat('0.001')) {
      const err =
        '🚨 Error: Insufficient ETH balance (< 0.001). You do not have enough ETH in your wallet to complete transactions. Please deposit more ETH and try again.';
      console.error(err);
      this.discord.fatalError('Low balance detected', new Error(err));
    }
  }

  /**
   * @function L2ToL1BatchMonitor
   * @description Monitor finality_status of tx hash to identify if funds have reached L1
   */
  private async L2ToL1BatchMonitor() {
    try {
      const savedTx = await this.prisma.l2tol1DepositBatch.findLedgerMany({
        where: {
          fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
        },
        select: {
          txnHash: true,
          assets: true,
          l1tokenAddress: true,
          l1BridgeAddress: true,
        },
      });

      for (const tx of savedTx) {
        try {
          const { finality_status, execution_status } = await this.config.snProvider.getTransactionStatus(tx.txnHash);
          console.log('>>>> finality_status: ', finality_status);
          console.log('>>>> execution_status: ', execution_status);

          if (finality_status === 'ACCEPTED_ON_L1' && execution_status === 'SUCCEEDED') {
            console.log('🚧 Initiating L1 token transfers!!', tx);

            // withdraw to L1 EOA
            await this.writeContract(tx.l1BridgeAddress, 'withdraw', bridgeABI, [tx.l1tokenAddress, tx.assets.toWeiString(), this.signerL1.address]);
          } else if (finality_status === 'REJECTED' || execution_status === 'REVERTED') {
            await this.prisma.l2tol1DepositBatch.updateMany({
              where: {
                fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
                txnHash: tx.txnHash,
              },
              data: {
                fundStatus: FUNDS_STATUS.BRIDGE_FAILED,
              },
            });
          } else {
            console.log('>>>> Running L2 to L1 Batch Monitor...');
          }
        } catch (e) {
          console.error(`Error processing transaction ${tx.txnHash}: `, e);
          this.discord.fatalError(`Transaction Error: ${tx.txnHash}`, e);
          continue;
        }
      }
    } catch (error) {
      console.error('Error in L2ToL1BatchMonitor: ', error);
      this.discord.fatalError(this.L2ToL1BatchMonitor.name, error);
    }
  }

  /**
   * @function L1ToL2BatchMonitor
   * @description Monitor finality_status of tx hash to identify if funds have reached L2
   */
  private async L1ToL2BatchMonitor() {
    try {
      const savedTx = await this.prisma.l1tol2WithdrawBatch.findLedgerMany({
        where: {
          fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
        },
        select: {
          txnHash: true,
          blockNumber: true,
          l2BridgeAddress: true,
        },
      });

      for (const tx of savedTx) {
        try {
          const token = getNetworkConfig().STARKGATE.find(item => item.l2_bridge_address === tx.l2BridgeAddress);
          const l1BridgeAddress = token ? token.l1_bridge_address : '';

          // calculate L2 tx hash from L1 `LogMessageToL2` event.
          const { l2Selector, payload, nonce } = await Starkgate.fetchL1TxDetails(l1BridgeAddress, tx.l2BridgeAddress, tx.blockNumber, tx.txnHash);

          const L2TxHash = hash.calculateL2MessageTxHash(
            l1BridgeAddress,
            tx.l2BridgeAddress,
            l2Selector,
            payload,
            constants.StarknetChainId.SN_SEPOLIA,
            nonce,
          );

          const { finality_status, execution_status } = await this.config.snProvider.getTransactionStatus(L2TxHash);

          if (finality_status === 'REJECTED' || execution_status === 'REVERTED') {
            // TODO? START Message Cancellation
            // wait for 5 days before depositWithMessageReclaim
            // test cancellation -> https://sepolia.starkscan.co/message-log/0x9026afe5a547b7e660590b3db17c13d00dbbbf635ba452a1ad855ab26574be9e_23_46_1
            await this.prisma.l1tol2WithdrawBatch.updateMany({
              where: {
                fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
                txnHash: tx.txnHash,
              },
              data: {
                fundStatus: FUNDS_STATUS.BRIDGE_FAILED,
              },
            });
          } else {
            console.log('>>>> Running L1 to L2 Batch Monitor...');
          }
        } catch (e) {
          console.error(`Error processing transaction ${tx.txnHash}: `, e);
          this.discord.fatalError(`Transaction Error: ${tx.txnHash}`, e);
          continue;
        }
      }
    } catch (error) {
      console.error('Error in L1ToL2BatchMonitor: ', error);
      this.discord.fatalError(this.L1ToL2BatchMonitor.name, error);
    }
  }
}

// ? ========================================
// ? dlya testa
// ? ========================================

if (require.main === module) {
  const main = async () => {
    // const monitoringService = new ProtocolMonitoring();
    // monitoringService.startMonitor();
  };

  main();
}
