require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { ethers } from 'ethers';
import { UiIncentiveDataProvider, ChainId, LegacyUiPoolDataProvider } from '@aave/contract-helpers';
import { formatReserves, formatUserSummaryAndIncentives } from '@aave/math-utils';
import * as markets from '@bgd-labs/aave-address-book';
import { MyBigNumber } from '@hashstackdev/itachi-sdk';
import dayjs from 'dayjs';

export class AaveMetrics {
  readonly poolDataProviderContract: LegacyUiPoolDataProvider;
  readonly incentiveDataProviderContract: UiIncentiveDataProvider;
  private reserves: any;
  private userReserves: any;
  private reserveIncentives: any;
  private userIncentives: any;

  constructor() {
    let provider;
    if (process.env.NODE_URL_ETH) {
      const node_url = process.env.NODE_URL_ETH;
      provider = new ethers.providers.JsonRpcProvider(node_url);
    } else {
      throw new Error('Invalid or missing private key and node url!!');
    }

    this.poolDataProviderContract = new LegacyUiPoolDataProvider({
      uiPoolDataProviderAddress: markets.AaveV3Sepolia.UI_POOL_DATA_PROVIDER,
      provider,
      chainId: ChainId.sepolia,
    });

    this.incentiveDataProviderContract = new UiIncentiveDataProvider({
      uiIncentiveDataProviderAddress: markets.AaveV3Sepolia.UI_INCENTIVE_DATA_PROVIDER,
      provider,
      chainId: ChainId.sepolia,
    });
  }

  async init(currentAccount: string) {
    try {
      [this.reserves, this.userReserves, this.reserveIncentives, this.userIncentives] = await Promise.all([
        this.poolDataProviderContract.getReservesHumanized({
          lendingPoolAddressProvider: markets.AaveV3Sepolia.POOL_ADDRESSES_PROVIDER,
        }),
        this.poolDataProviderContract.getUserReservesHumanized({
          lendingPoolAddressProvider: markets.AaveV3Sepolia.POOL_ADDRESSES_PROVIDER,
          user: currentAccount,
        }),
        this.incentiveDataProviderContract.getReservesIncentivesDataHumanized({
          lendingPoolAddressProvider: markets.AaveV3Sepolia.POOL_ADDRESSES_PROVIDER,
        }),
        this.incentiveDataProviderContract.getUserReservesIncentivesDataHumanized({
          lendingPoolAddressProvider: markets.AaveV3Sepolia.POOL_ADDRESSES_PROVIDER,
          user: currentAccount,
        }),
      ]);
    } catch (error) {
      console.error('Error initializing AaveMetrics:', error);
      throw error;
    }
  }

  async userMetrics(underlyingAsset: string) {
    if (!this.reserves || !this.userReserves) {
      throw new Error('Please call init() before accessing metrics');
    }

    try {
      const reservesArray = this.reserves.reservesData;
      const baseCurrencyData = this.reserves.baseCurrencyData;
      const userReservesArray = this.userReserves.userReserves;
      const currentTimestamp = dayjs().unix();

      const formattedPoolReserves = formatReserves({
        reserves: reservesArray,
        currentTimestamp,
        marketReferenceCurrencyDecimals: baseCurrencyData.marketReferenceCurrencyDecimals,
        marketReferencePriceInUsd: baseCurrencyData.marketReferenceCurrencyPriceInUsd,
      });

      const userSummary = formatUserSummaryAndIncentives({
        currentTimestamp,
        marketReferencePriceInUsd: baseCurrencyData.marketReferenceCurrencyPriceInUsd,
        marketReferenceCurrencyDecimals: baseCurrencyData.marketReferenceCurrencyDecimals,
        userReserves: userReservesArray,
        formattedReserves: formattedPoolReserves,
        userEmodeCategoryId: this.userReserves.userEmodeCategoryId,
        reserveIncentives: this.reserveIncentives,
        userIncentives: this.userIncentives,
      });

      const normalizedUnderlyingAsset = ethers.utils.getAddress(underlyingAsset);
      const asset = userSummary.userReservesData.find((item: any) => ethers.utils.getAddress(item.underlyingAsset) === normalizedUnderlyingAsset);

      if (!asset) {
        throw new Error(`Invalid underlying asset: ${underlyingAsset}`);
      }

      return {
        aTokenBalance: new MyBigNumber(asset.underlyingBalance.toString() || '0', asset.reserve.decimals),
        apy: asset.reserve.supplyAPY,
      };
    } catch (error) {
      console.error('Error in userMetrics:', error);
      throw error;
    }
  }
}

if (require.main === module) {
  async function run() {
    const serv = new AaveMetrics();
    const userAddress = '0x242d286D23F457Bd580d609439d2c4b6d36Fa034';
    const assetAddress = '0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85d5E4C8';

    await serv.init(userAddress);
    const metrics = await serv.userMetrics(assetAddress);
    console.log('User Metrics:', metrics);
  }
  run();
}
