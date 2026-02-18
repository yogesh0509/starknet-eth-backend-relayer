// ==========================================================================
// VAULT FACTORY Contract Services
// ==========================================================================
// - To interact with HASHSTACK vault factory contracts deployed on starknet
// ==========================================================================

require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });
import { ContractModule, Executor, getSepoiaDevConfig, IViewCall } from '@hashstackdev/itachi-sdk';
import { BigNumberish, Contract, Uint256, uint256 } from 'starknet';
import strategyVaultABI from '../abi/L2/STRATEGY_VAULT.abi.json';
import CONFIG from '../constants';
import { GLOBAL_L2_RELAYER_WALLET_PATH } from '../utils';

/**
 * @class StarkgateBridge
 * @description To withdraw funds from l1 to l2.
 */
export class StrategyVault extends ContractModule {
  readonly contract: Contract;
  readonly contractAddr: string;
  readonly executor: Executor;

  constructor(contractAddr: string) {
    const config = getSepoiaDevConfig(GLOBAL_L2_RELAYER_WALLET_PATH);
    super(config);
    this.contract = new Contract(strategyVaultABI, contractAddr, config.snProvider as any);
    this.contractAddr = contractAddr;
    this.executor = new Executor(config, 'admin');
  }

  async buffer() {
    try {
      const call: IViewCall = await this.buildCall(this.contract as any, 'buffer', []);
      const result = await this.executeMultiViewCall([call]);
      const calldata = result.retdata;
      // [ 2n, 1001100n, 0n ]
      if (calldata.length != 3) {
        throw Error(`Invalid calldata length!`);
      }

      const assets = uint256.uint256ToBN({ low: calldata[1], high: calldata[2] });
      return assets;
    } catch (error) {
      throw error;
    }
  }

  async get_batch_id() {
    try {
      const call: IViewCall = await this.buildCall(this.contract as any, 'batch_id', []);
      const result = await this.executeMultiViewCall([call]);
      const callData: BigNumberish[] = result.retdata;
      // return something like[2n, 2n, 0]
      const batch_id = uint256.uint256ToBN({ low: callData[1], high: callData[2] });
      return Number(batch_id);
    } catch (error) {
      throw error;
    }
  }

  async get_withdrawal_batch(batch_id: BigNumberish) {
    try {
      const call: IViewCall = await this.buildCall(this.contract as any, 'get_withdrawal_batch', [batch_id]);
      const result = await this.executeMultiViewCall([call]);
      const callData: BigNumberish[] = result.retdata;
      return {
        total_shares: Number(Number(uint256.uint256ToBN({ low: callData[1], high: callData[2] }))),
        total_assets: Number(Number(uint256.uint256ToBN({ low: callData[3], high: callData[4] }))),
        processed: callData[5],
      };
    } catch (error) {
      throw error;
    }
  }

  async total_assets() {
    try {
      const call: IViewCall = await this.buildCall(this.contract as any, 'total_assets', []);
      const result = await this.executeMultiViewCall([call]);
      // It will return 3 values in
      const callData: BigNumberish[] = result.retdata;
      return Number(uint256.uint256ToBN({ low: callData[1], high: callData[2] }));
    } catch (error) {
      throw error;
    }
  }

  async l1_net_asset_value() {
    try {
      const call: IViewCall = await this.buildCall(this.contract as any, 'l1_net_asset_value', []);
      const result = await this.executeMultiViewCall([call]);
      const callData: BigNumberish[] = result.retdata;
      return Number(uint256.uint256ToBN({ low: callData[1], high: callData[2] }));
    } catch (error) {
      throw error;
    }
  }

  // Helper functions

  async deposit(assets: Uint256, receiver: BigNumberish) {
    try {
      const call = this.buildMethod(this.contractAddr, 'deposit', [assets, receiver], ['assets', 'receiver']);
      const result = await this.executor.execute([call]);
      return result;
    } catch (error) {
      throw error;
    }
  }
}

if (require.main === module) {
  const main = async () => {
    const serv = new StrategyVault(CONFIG.SEPOLIA.L2_STRATEGY_VAULT[0].AAVE[0].vaultAddress);
  };
  main()
    .then(() => {
      console.log('Test script ran successfully ☑️');
    })
    .catch(error => {
      console.log(error);
    });
}
