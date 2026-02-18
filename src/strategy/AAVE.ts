import { cairo } from 'starknet';
import { getAddress } from 'ethers6';
import { SPEND_TYPE } from '@prisma/client';
import { MyBigNumber } from '@hashstackdev/itachi-sdk';
import * as markets from '@bgd-labs/aave-address-book';
import { IPool_ABI } from '@bgd-labs/aave-address-book/abis';
import { EthereumContractService, StrategyVault, VaultFactory } from '../ContractServices/index';
import { prisma } from '../extensions';
import { getNetworkConfig } from '../utils';
import ERC20ABI from '../abi/L1/ERC20.abi.json';
import { getDiscordInstance } from '../index';
import { AaveMetrics } from '../utils/AaveMetrics';

/**
 * @class AAVE interactions
 */
export class AAVE extends EthereumContractService {
  readonly contractAddress: string;
  readonly prisma;
  readonly metrics: AaveMetrics;
  readonly myVault: VaultFactory;
  readonly aaveMarket: any;
  readonly discord;

  // token address used for bridging in some cases are different than token address used for dapp deposit.
  readonly l1TokenMapping: { [key: string]: string } = {
    '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238': '0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8', // usdc
  };

  private static instance: AAVE;
  private initialized: boolean = false;

  constructor() {
    super();
    this.prisma = prisma;
    this.metrics = new AaveMetrics();
    this.myVault = VaultFactory.getInstance(getNetworkConfig().VAULT_FACTORY_ADDRESS);
    this.discord = getDiscordInstance();

    const networkMarkets: { [key: string]: any } = {
      SEPOLIA: markets.AaveV3Sepolia,
      MAINNET: markets.AaveV3Ethereum,
    };

    this.aaveMarket = networkMarkets[process.env.NETWORK!];

    if (!this.aaveMarket) {
      const error = new Error('Invalid network');
      this.discord.fatalError(`Error in AAVE constructor: ${error.message}`);
      throw error;
    }

    this.contractAddress = getAddress(this.aaveMarket.POOL);
  }

  public static async getInstance(): Promise<AAVE> {
    if (!AAVE.instance) {
      AAVE.instance = new AAVE();
      await AAVE.instance.init();
    }
    return AAVE.instance;
  }

  async init(): Promise<void> {
    if (!this.initialized) {
      try {
        await this.metrics.init(this.signerL1.address);
        this.initialized = true;
      } catch (error) {
        console.error(error);
        await this.discord.fatalError(`Error in AAVE init: ${error}`);
        throw error;
      }
    }
  }

  async deposit(assetAddress: string, amount: MyBigNumber, curr_batch: number) {
    console.log('>>>> Requesting Deposit to AAVE!!');
    try {
      const tokenSymbol = getNetworkConfig().STARKGATE.find(item => item.l1_token_address === assetAddress)?.symbol;
      const strategyVaultAddress = getNetworkConfig().L2_STRATEGY_VAULT[0].AAVE.find(item => item.token === tokenSymbol)?.vaultAddress;
      const aaveAddress = this.l1TokenMapping[assetAddress] || assetAddress;

      if (!strategyVaultAddress || !tokenSymbol) {
        console.error('>>>> Error: strategyVaultAddress ', strategyVaultAddress, 'not found!!');
        return;
      }
      const strategyVault = new StrategyVault(strategyVaultAddress);
      const l2NetAssetValue = MyBigNumber.fromWei(await strategyVault.l1_net_asset_value(), amount.getDecimals());
      const { aTokenBalance } = await this.getBalance(tokenSymbol);
      const currL1NetAssetValue = aTokenBalance.plus(amount);

      await this.writeContract(aaveAddress, 'approve', JSON.stringify(ERC20ABI), [this.contractAddress, amount.toWeiString()]);

      const call = await this.writeContract(this.contractAddress, 'supply', JSON.stringify(IPool_ABI), [
        aaveAddress,
        amount.toWeiString(),
        this.signerL1.address,
        '0',
      ]);

      if (call) {
        const aTokenAddress = getAddress(this.aaveMarket.ASSETS[tokenSymbol as keyof typeof this.aaveMarket.ASSETS].A_TOKEN);

        const oldRecord = await this.prisma.l1StrategyLedger.findLedgerFirst({
          where: {
            l1tokenAddress: assetAddress,
            dappAddress: this.contractAddress,
          },
          select: {
            assets: true,
          },
          orderBy: {
            createdon: 'desc',
          },
        });

        const prevAssets = oldRecord !== null ? oldRecord.assets.plus(amount) : amount;
        const newRecord = await this.prisma.l1StrategyLedger.createLedger({
          data: {
            assets: prevAssets,
            shares: currL1NetAssetValue,
            l1tokenAddress: assetAddress,
            strategyAddress: aTokenAddress,
            strategyVaultAddress: strategyVaultAddress,
            dappAddress: this.contractAddress,
            batchId: -1,
            spendType: SPEND_TYPE.DEPOSIT,
            blockNumber: call.blockNumber,
          },
        });
        console.log('✅ AAVE DEPOSIT STORED: ', newRecord);

        if (!currL1NetAssetValue.isGreaterThan(l2NetAssetValue)) {
          throw new Error('Failed to set l1 net asset value for deposits!!');
        }

        await this.myVault.set_l1_net_asset_value(
          getNetworkConfig().CHAIN_ID,
          aTokenAddress,
          cairo.uint256(currL1NetAssetValue.toWeiString()),
          cairo.uint256(amount.toWeiString()),
        );
      }
    } catch (error) {
      console.error('Error in AAVE deposit:', error);
      await this.discord.fatalError(`Error in AAVE deposit: ${error}`);
      throw error;
    }
  }

  async withdraw(assetAddress: string, amount: MyBigNumber, curr_batch: number) {
    console.log('>>>> Requesting Withdrawal from AAVE!!');
    try {
      const tokenSymbol = getNetworkConfig().STARKGATE.find(item => item.l1_token_address === assetAddress)?.symbol;
      const strategyVaultAddress = getNetworkConfig().L2_STRATEGY_VAULT[0].AAVE.find(item => item.token === tokenSymbol)?.vaultAddress;
      const aaveAddress = this.l1TokenMapping[assetAddress] || assetAddress;

      if (!tokenSymbol || !strategyVaultAddress) {
        return;
      }

      const strategyVault = new StrategyVault(strategyVaultAddress);
      const l2NetAssetValue = MyBigNumber.fromWei(await strategyVault.l1_net_asset_value(), amount.getDecimals());
      const { aTokenBalance } = await this.getBalance(tokenSymbol);
      const currL1NetAssetValue = aTokenBalance.minus(amount);

      if (strategyVaultAddress) {
        const call = await this.writeContract(this.contractAddress, 'withdraw', JSON.stringify(IPool_ABI), [
          aaveAddress,
          amount.toWeiString(),
          this.signerL1.address,
        ]);

        if (call) {
          const aTokenAddress = getAddress(this.aaveMarket.ASSETS[tokenSymbol as keyof typeof this.aaveMarket.ASSETS].A_TOKEN);
          const oldRecord = await this.prisma.l1StrategyLedger.findLedgerFirst({
            where: {
              l1tokenAddress: assetAddress,
              dappAddress: this.contractAddress,
            },
            select: {
              assets: true,
            },
            orderBy: {
              createdon: 'desc',
            },
          });
          const prevAssets = oldRecord?.assets?.minus(amount) ?? new MyBigNumber(0, amount.getDecimals());
          const newRecord = await this.prisma.l1StrategyLedger.createLedger({
            data: {
              assets: prevAssets,
              shares: currL1NetAssetValue,
              l1tokenAddress: assetAddress,
              strategyAddress: aTokenAddress,
              strategyVaultAddress: strategyVaultAddress,
              dappAddress: this.contractAddress,
              batchId: curr_batch,
              spendType: SPEND_TYPE.WITHDRAWAL,
              blockNumber: call.blockNumber,
            },
          });
          console.log('✅ AAVE WITHDRAWAL STORED: ', newRecord);

          if (currL1NetAssetValue.isGreaterThan(l2NetAssetValue)) {
            throw new Error('Failed to set l1 net asset value for deposits!!');
          }

          await this.myVault.set_l1_net_asset_value(
            getNetworkConfig().CHAIN_ID,
            aTokenAddress,
            cairo.uint256(currL1NetAssetValue.toWeiString()),
            cairo.uint256(0),
          );
        }
      }
    } catch (error) {
      console.error('Error in AAVE withdraw:', error);
      await this.discord.fatalError(`Error in AAVE withdraw: ${error}`);
      throw error;
    }
  }

  async getBalance(assetName: string) {
    const underlyingToken = this.aaveMarket.ASSETS[assetName as keyof typeof this.aaveMarket.ASSETS].UNDERLYING;
    return await this.metrics.userMetrics(getAddress(underlyingToken));
  }

  getL1StrategyAddress(assetName: string) {
    return this.aaveMarket.ASSETS[assetName as keyof typeof this.aaveMarket.ASSETS].A_TOKEN;
  }
}

if (require.main === module) {
  async function run() {
    const strategy = await AAVE.getInstance();
    // await strategy.deposit('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', MyBigNumber.fromWei(2.569314, 6), -1);
    console.log(await strategy.getBalance('USDT'));
  }
  run();
}
