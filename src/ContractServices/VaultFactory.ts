// ==========================================================================
// VAULT FACTORY Contract Services
// ==========================================================================
// - To interact with HASHSTACK vault factory contracts deployed on starknet
// ==========================================================================

require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { ContractModule, Executor, getSepoiaDevConfig } from '@hashstackdev/itachi-sdk';
import { BigNumberish, Call, Contract, uint256, Uint256 } from 'starknet';
import vaultFactoryABI from '../abi/L2/VAULT_FACTORY.abi.json';
import CONFIG from '../constants';
import { GLOBAL_L2_RELAYER_WALLET_PATH } from '../utils';

/**
 * @class StarkgateBridge
 * @description To withdraw funds from l1 to l2.
 */
export class VaultFactory extends ContractModule {
  private static instance: VaultFactory | null = null;
  private static isProcessing: boolean = false;
  private queue: (() => Promise<any>)[] = [];

  readonly contract: Contract;
  readonly contractAddr: string;
  readonly executor: Executor;

  private constructor(contractAddr: string) {
    const config = getSepoiaDevConfig(GLOBAL_L2_RELAYER_WALLET_PATH);
    super(config);
    this.contract = new Contract(vaultFactoryABI, contractAddr, config.snProvider as any);
    this.contractAddr = contractAddr;
    this.executor = new Executor(config, 'admin');
  }

  // Singleton instance getter
  public static getInstance(contractAddr: string): VaultFactory {
    if (!this.instance) {
      this.instance = new VaultFactory(contractAddr);
    }
    return this.instance;
  }

  // Function to process the queue
  private async processQueue() {
    while (this.queue.length > 0) {
      const nextTask = this.queue.shift();
      if (nextTask) {
        await nextTask();
      }
    }
    VaultFactory.isProcessing = false;
  }

  // Generic function to queue method calls
  private queueTask(task: () => Promise<any>): Promise<any> {
    return new Promise((resolve, reject) => {
      const wrappedTask = async () => {
        try {
          const result = await task();
          resolve(result);
        } catch (error) {
          reject(error);
        } finally {
          this.processQueue();
        }
      };

      this.queue.push(wrappedTask);

      if (!VaultFactory.isProcessing) {
        VaultFactory.isProcessing = true;
        this.processQueue();
      }
    });
  }

  // deposit_funds_to_l1(asset, vault, bridge_identifier, receiver, amount)
  public async deposit_funds_to_l1(vault: BigNumberish[], bridge_identifier: BigNumberish, receiver: BigNumberish): Promise<any> {
    return this.queueTask(async () => {
      const call = this.buildMethod(
        this.contractAddr,
        'deposit_funds_to_l1',
        [vault, bridge_identifier, receiver],
        ['vault', 'bridge_identifier', 'receiver'],
      );
      const result = await this.executor.execute([call]);
      return result;
    });
  }

  public async set_l1_net_asset_value(
    chain_id: BigNumberish,
    strategy: BigNumberish,
    new_value: Uint256,
    underlying_deposited: Uint256,
  ): Promise<any> {
    return this.queueTask(async () => {
      const call = this.buildMethod(
        this.contractAddr,
        'set_l1_net_asset_value',
        [chain_id, strategy, new_value, underlying_deposited],
        ['chain_id', 'strategy', 'new_value', 'underlying_deposited'],
      );
      const result = await this.executor.execute([call]);
      console.log(
        `>>>> Total asset value for strategy ${String(strategy)} changed to ${Number(uint256.uint256ToBN({ low: new_value.low, high: new_value.high }))}`,
      );
      return result;
    });
  }

  public async withdrawal_batch_sent(chain_id: BigNumberish, strategy: BigNumberish, batch_id: Uint256): Promise<any> {
    return this.queueTask(async () => {
      const call = this.buildMethod(this.contractAddr, 'withdrawal_batch_sent', [chain_id, strategy, batch_id], ['chain_id', 'strategy', 'batch_id']);
      const result = await this.executor.execute([call]);
      return result;
    });
  }

  public async claim_withdrawal(
    chain_id: BigNumberish,
    strategy: BigNumberish,
    user: BigNumberish,
    batch_id: Uint256,
    shares: Uint256,
    assets: Uint256,
  ): Promise<any> {
    return this.queueTask(async () => {
      const call = this.buildMethod(
        this.contractAddr,
        'claim_withdrawal',
        [chain_id, strategy, user, batch_id, shares, assets],
        ['chain_id', 'strategy', 'user', 'batch_id', 'shares', 'assets'],
      );
      // const result = await this.executor.execute([call]);
      return call;
    });
  }

  public async execute_multi_call_utils(calls: Call[]): Promise<any> {
    return this.queueTask(async () => {
      if (calls.length > 0) {
        const result = await this.executor.execute(calls);
        return result;
      } else {
        return null;
      }
    });
  }
}

// ? ===========================
// ? dlya testa
// ? ===========================
if (require.main === module) {
  const main = async () => {
    const vaultFactoryService = VaultFactory.getInstance(CONFIG.SEPOLIA.VAULT_FACTORY_ADDRESS);
    // Example usage of the service methods
    await vaultFactoryService.deposit_funds_to_l1([123], 1, 2);
  };

  main()
    .then(() => {
      console.log('Test script ran successfully ☑️');
    })
    .catch(error => {
      console.log(error);
    });
}
