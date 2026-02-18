// ======================================================================
// Starkgate Bridge Contract Services
// ======================================================================
// - To interact with Hashstack starknet contracts on Starkgate bridge
// ======================================================================

require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { Contract, TransactionReceipt } from 'ethers6';
import Bridge from './Bridge';
import { getNetworkConfig } from '../utils';
import StarknetMessagingABI from '../abi/L1/StarknetMessaging.json';
import bridgeABI from '../abi/L1/StarkgateBridge.abi.json';
import erc20ABI from '../abi/L1/ERC20.abi.json';

/**
 * @class StarkgateBridge
 * @description To withdraw funds from l1 to l2.
 */

export class Starkgate extends Bridge {
  static instance: Starkgate | null = null;
  static BridgeContract: Contract;

  constructor() {
    super('STARKGATE');
    Starkgate.BridgeContract = new Contract(getNetworkConfig().STARKGATE_CORE_ADDRESS, StarknetMessagingABI, this.providerL1);
  }

  public static getInstance(): Starkgate {
    if (!this.instance) {
      this.instance = new Starkgate();
    }
    return this.instance;
  }

  public async bridgeUserWithdrawal(
    bridgeAddress: string,
    tokenAddress: string,
    amount: bigint,
    batchId: number,
    strategyL1Address: string,
  ): Promise<TransactionReceipt | null> {
    try {
      await this.writeContract(tokenAddress, 'approve', JSON.stringify(erc20ABI), [bridgeAddress, amount.toString()]);
      const messagePayload = [getNetworkConfig().CHAIN_ID, strategyL1Address, batchId.toString()];
      const estimateFee = await this.readContract(bridgeAddress, 'estimateDepositFeeWei', [], bridgeABI);
      const tx = await this.writeContract(
        bridgeAddress,
        'depositWithMessage',
        bridgeABI,
        [tokenAddress, amount.toString(), getNetworkConfig().VAULT_FACTORY_ADDRESS, messagePayload],
        estimateFee,
      );
      return tx;
    } catch (error) {
      throw error;
    }
  }

  public async depositWithMessageCancelRequest(
    bridgeAddress: string,
    tokenAddress: string,
    amount: bigint,
    l2Recipient: bigint,
    message: bigint[],
    nonce: number,
  ): Promise<TransactionReceipt | null> {
    try {
      const tx = await this.writeContract(bridgeAddress, 'depositWithMessageCancelRequest', bridgeABI, [
        tokenAddress,
        amount.toString(),
        l2Recipient,
        message,
        nonce,
      ]);
      return tx;
    } catch (error) {
      throw error;
    }
  }

  public async depositWithMessageReclaim(
    bridgeAddress: string,
    tokenAddress: string,
    amount: bigint,
    l2Recipient: bigint,
    nonce: number,
  ): Promise<TransactionReceipt | null> {
    try {
      const tx = await this.writeContract(bridgeAddress, 'depositWithMessageReclaim', bridgeABI, [
        tokenAddress,
        amount.toString(),
        l2Recipient,
        nonce,
      ]);
      return tx;
    } catch (error) {
      throw error;
    }
  }

  public static async fetchL1TxDetails(l1_bridge_address: string, l2_bridge_address: string, blockNumber: number, txHash: string) {
    try {
      const events = await this.BridgeContract.queryFilter(
        this.BridgeContract.filters.LogMessageToL2(
          l1_bridge_address,
          BigInt(l2_bridge_address), // l2 bridge address
        ),
        blockNumber,
        blockNumber,
      );
      for (const event of events) {
        if (event.transactionHash === txHash) {
          const eventArgs = (event as any).args;
          return {
            l2Selector: eventArgs[2],
            payload: eventArgs[3],
            nonce: eventArgs[4],
          };
        }
      }
      throw new Error('Invalid L1 tx details');
    } catch (error) {
      throw error;
    }
  }
}

// ? ===========================
// ? dlya testa
// ? ===========================
if (require.main === module) {
  const main = async () => {
    const serv = new Starkgate();
    await serv.bridgeUserWithdrawal(
      '0x86dC0B32a5045FFa48D9a60B7e7Ca32F11faCd7B',
      '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
      10n,
      1,
      '0x16da4541ad1807f4443d92d26044c1147406eb80',
    );
  };

  main()
    .then(() => {
      console.log('Test script ran successfully ☑️');
    })
    .catch(error => {
      console.log(error);
    });
}
