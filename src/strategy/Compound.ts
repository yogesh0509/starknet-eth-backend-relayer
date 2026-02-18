import { cairo } from 'starknet';
import { getAddress } from 'ethers6';
import { SPEND_TYPE } from '@prisma/client';
import { MyBigNumber } from '@hashstackdev/itachi-sdk';
import CONFIG from '../constants/index';
import { EthereumContractService, StrategyVault, VaultFactory } from '../ContractServices/index';
import { prisma } from '../extensions';
import { getNetworkConfig, getTokenDecimalsFromAssetName } from '../utils';
import COMPOUND_TOKEN_ABI from '../abi/L1/compoundToken.json';
import ERC20ABI from '../abi/L1/ERC20.abi.json';
import { getDiscordInstance } from '../index';

export class Compound extends EthereumContractService {
  readonly l1TokenMapping: { [key: string]: string } = {
    USDC: '0xAec1F48e02Cfb822Be958B68C7957156EB3F0b6e', // cUSDCv3Address
    WETH: '0x2943ac1216979aD8dB76D9147F64E61adc126e96', // cWETHv3
  };
  readonly prisma;
  readonly metrics: any;
  readonly myVault: VaultFactory;
  readonly discord;

  constructor() {
    super();
    this.prisma = prisma;
    this.myVault = VaultFactory.getInstance(CONFIG[process.env.NETWORK as keyof typeof CONFIG].VAULT_FACTORY_ADDRESS);
    this.discord = getDiscordInstance();
  }

  /**
   * Compound deposit handler
   * @param assetAddress string - Asset address which will be deposited to strategy
   * @param amount MyBigNumber - Amount to be deposited
   * @param curr_batch number - Batch number ( currently not in use )
   */
  async deposit(assetAddress: string, amount: MyBigNumber, curr_batch: number) {
    console.log('>>>> Requesting Deposit to COMPOUND!!');
    try {
      const tokenSymbol = getNetworkConfig().STARKGATE.find(item => item.l1_token_address === assetAddress)?.symbol;
      const strategyVaultAddress = getNetworkConfig().L2_STRATEGY_VAULT[0].COMPOUND.find(item => item.token === tokenSymbol)?.vaultAddress;
      const compoundTokenAddress = this.l1TokenMapping[tokenSymbol as keyof typeof this.l1TokenMapping];

      if (!strategyVaultAddress || !tokenSymbol) {
        console.error('>>>> Error: strategyVaultAddress ', strategyVaultAddress, 'not found!!');
        return;
      }
      const strategyVault = new StrategyVault(strategyVaultAddress);
      const l2NetAssetValue = MyBigNumber.fromWei(await strategyVault.l1_net_asset_value(), amount.getDecimals());
      const { tokenBalance } = await this.getBalance(tokenSymbol);
      const currL1NetAssetValue = tokenBalance.plus(amount);

      await this.writeContract(assetAddress, 'approve', JSON.stringify(ERC20ABI), [compoundTokenAddress, amount.toWeiString()]);

      const call = await this.writeContract(compoundTokenAddress, 'supply', JSON.stringify(COMPOUND_TOKEN_ABI), [
        getAddress(assetAddress),
        amount.toWeiString(),
      ]);

      if (call) {
        const oldRecord = await this.prisma.l1StrategyLedger.findLedgerFirst({
          where: {
            l1tokenAddress: assetAddress,
            dappAddress: compoundTokenAddress,
          },
          select: {
            assets: true,
          },
          orderBy: {
            createdon: 'desc',
          },
        });

        const prevAssets: MyBigNumber = oldRecord !== null ? oldRecord.assets.plus(amount) : amount;
        const newRecord = await this.prisma.l1StrategyLedger.createLedger({
          data: {
            assets: prevAssets,
            shares: currL1NetAssetValue,
            l1tokenAddress: assetAddress,
            strategyAddress: compoundTokenAddress,
            strategyVaultAddress: strategyVaultAddress,
            dappAddress: compoundTokenAddress,
            batchId: -1,
            spendType: SPEND_TYPE.DEPOSIT,
            blockNumber: call.blockNumber,
          },
        });

        console.log('✅ COMPOUND DEPOSIT STORED: ', newRecord);

        if (!currL1NetAssetValue.isGreaterThan(l2NetAssetValue)) {
          throw new Error('Failed to set l1 net asset value for deposits!!');
        }

        await this.myVault.set_l1_net_asset_value(
          CONFIG[process.env.NETWORK as keyof typeof CONFIG].CHAIN_ID,
          compoundTokenAddress,
          cairo.uint256(currL1NetAssetValue.toWeiString()),
          cairo.uint256(amount.toWeiString()),
        );
      }
    } catch (error) {
      console.error('Error in Compound deposit:', error);
      await this.discord.fatalError(`Error in Compound deposit: ${error}`);
      throw error;
    }
  }

  async withdraw(assetAddress: string, amount: MyBigNumber, curr_batch: number) {
    console.log('>>>> Requesting Withdrawal from COMPOUND!!');

    const tokenSymbol = getNetworkConfig().STARKGATE.find(item => item.l1_token_address === assetAddress)?.symbol;
    const strategyVaultAddress = getNetworkConfig().L2_STRATEGY_VAULT[0].COMPOUND.find(item => item.token === tokenSymbol)?.vaultAddress;
    const compoundTokenAddress = this.l1TokenMapping[tokenSymbol as keyof typeof this.l1TokenMapping];

    if (!tokenSymbol || !strategyVaultAddress) {
      return;
    }

    const strategyVault = new StrategyVault(strategyVaultAddress);
    const l2NetAssetValue = MyBigNumber.fromWei(await strategyVault.l1_net_asset_value(), amount.getDecimals());
    const { tokenBalance } = await this.getBalance(tokenSymbol);
    const currL1NetAssetValue = tokenBalance.minus(amount);

    try {
      const call = await this.writeContract(compoundTokenAddress, 'withdraw', JSON.stringify(COMPOUND_TOKEN_ABI), [
        assetAddress,
        amount.toWeiString(),
      ]);

      if (call) {
        const oldRecord = await this.prisma.l1StrategyLedger.findLedgerFirst({
          where: {
            l1tokenAddress: assetAddress,
            dappAddress: compoundTokenAddress,
          },
          select: {
            assets: true,
          },
          orderBy: {
            createdon: 'desc',
          },
        });

        const prevAssets = oldRecord !== null ? oldRecord.assets.minus(amount) : new MyBigNumber(0, amount.getDecimals());
        const newRecord = await this.prisma.l1StrategyLedger.createLedger({
          data: {
            assets: prevAssets,
            shares: currL1NetAssetValue,
            l1tokenAddress: assetAddress,
            strategyAddress: compoundTokenAddress,
            strategyVaultAddress: String(strategyVaultAddress),
            dappAddress: compoundTokenAddress,
            batchId: curr_batch,
            spendType: SPEND_TYPE.WITHDRAWAL,
            blockNumber: call.blockNumber,
          },
        });

        console.log('✅ COMPOUND WITHDRAWAL STORED: ', newRecord);

        if (currL1NetAssetValue.isGreaterThan(l2NetAssetValue)) {
          throw new Error('Failed to set l1 net asset value for deposits!!');
        }

        await this.myVault.set_l1_net_asset_value(
          CONFIG[process.env.NETWORK as keyof typeof CONFIG].CHAIN_ID,
          compoundTokenAddress,
          cairo.uint256(currL1NetAssetValue.toWeiString()),
          cairo.uint256(0),
        );
      }
    } catch (error) {
      console.error('Error in Compound withdraw:', error);
      await this.discord.fatalError(`Error in Compound withdraw: ${error}`);
      throw error;
    }
  }

  async getBalance(assetName: string) {
    const secondsPerYear = 60 * 60 * 24 * 365;
    const compoundTokenAddress = this.getL1StrategyAddress(assetName);

    const tokenBalanceObj = await this.readContract(
      compoundTokenAddress,
      'balanceOf',
      [getAddress(this.signerL1.address)],
      JSON.stringify(COMPOUND_TOKEN_ABI),
    );

    const utilizationRate = await this.readContract(compoundTokenAddress, 'getUtilization', [], JSON.stringify(COMPOUND_TOKEN_ABI));
    const supplyRate = await this.readContract(compoundTokenAddress, 'getSupplyRate', [utilizationRate], JSON.stringify(COMPOUND_TOKEN_ABI));

    const apy = String((Number(supplyRate) / 10 ** 18) * secondsPerYear);
    const tokenBalance = MyBigNumber.fromWei(tokenBalanceObj, getTokenDecimalsFromAssetName(assetName));

    return {
      tokenBalance,
      apy,
    };
  }

  getL1StrategyAddress(assetName: string) {
    return getAddress(this.l1TokenMapping[assetName]);
  }
}

if (require.main === module) {
  async function run() {
    const compound = new Compound();
    await compound.deposit('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238', MyBigNumber.fromWei(2569314, 6), -1);
  }
  run();
}
