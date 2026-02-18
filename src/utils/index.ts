import { Address, getSepoiaDevConfig, IDevConfig } from '@hashstackdev/itachi-sdk';
import CONFIG from '../constants';
import { getAddress } from 'ethers6';
import { PrismaClient } from '@prisma/client';
import { Starkgate } from '../ContractServices';
import { constants, hash } from 'starknet';

export * from './Ethereum';
export * from './Starknet';

export const getTokenDecimalsFromL1Address = (tokenAddress: string): number | null => {
  const underlyingToken = getNetworkConfig().STARKGATE.find(item => item.l1_token_address === tokenAddress);
  if (!underlyingToken || !underlyingToken.decimals) {
    console.log(`>>>> L1 token address ${tokenAddress} not found`);
    return null;
  }
  return underlyingToken?.decimals;
};

export const getTokenDecimalsFromAssetName = (assetName: string): number => {
  const underlyingToken = getNetworkConfig().STARKGATE.find(item => item.symbol === assetName);
  if (!underlyingToken || !underlyingToken.decimals) {
    throw new Error(`L1 token address ${assetName} not found`);
  }
  return underlyingToken?.decimals;
};

export const getDetailsFromStrategyVaultAddress = (strategyVaultAddress: Address) => {
  const strategy = getNetworkConfig().L2_STRATEGY_VAULT[0];
  for (const dapp of Object.keys(strategy)) {
    const vaults = strategy[dapp as keyof typeof strategy];

    if (Array.isArray(vaults)) {
      const vault = vaults.find(v => strategyVaultAddress.eq(v.vaultAddress));
      if (vault) {
        const underlyingToken = getNetworkConfig().STARKGATE.find(item => item.symbol === vault.token);

        if (underlyingToken) {
          return {
            dappName: dapp,
            decimals: underlyingToken.decimals,
            depositThreshold: vault.THRESHOLD_DEPOSIT_AMOUNT,
            l1_token_address: getAddress(underlyingToken.l1_token_address),
            l1_bridge_address: getAddress(underlyingToken.l1_bridge_address),
            l2_token_address: new Address(underlyingToken.l2_token_address),
            l2_bridge_address: new Address(underlyingToken.l2_bridge_address),
            tokenSymbol: vault.token,
            withdrawThreshold: vault.THRESHOLD_WITHDRAW_AMOUNT,
          };
        }
      }
    }
  }

  return null;
};

export async function getL2lastProcessedBridgeBlock(): Promise<number> {
  const myPrisma = new PrismaClient();
  const config: IDevConfig = getSepoiaDevConfig(GLOBAL_L2_RELAYER_WALLET_PATH);

  const lastL2SavedRecord = await myPrisma.l1tol2WithdrawBatch.findFirst({
    orderBy: {
      createdon: 'desc',
    },
    select: {
      blockNumber: true,
      l2BridgeAddress: true,
      txnHash: true,
    },
  });

  if (!lastL2SavedRecord) {
    return parseInt(process.env.L2_CURSOR_FOR_L1_TO_L2_MESSAGE || '1');
  }
  const l2BridgeAddress = new Address(lastL2SavedRecord.l2BridgeAddress);
  const token = getNetworkConfig().STARKGATE.find(item => l2BridgeAddress.eq(item.l2_bridge_address));
  const l1BridgeAddress = token ? token.l1_bridge_address : '';

  // calculate L2 tx hash from L1 `LogMessageToL2` event.
  const { l2Selector, payload, nonce } = await Starkgate.fetchL1TxDetails(
    l1BridgeAddress,
    l2BridgeAddress.address,
    lastL2SavedRecord.blockNumber,
    lastL2SavedRecord.txnHash,
  );

  const L2TxHash = hash.calculateL2MessageTxHash(
    l1BridgeAddress,
    l2BridgeAddress.address,
    l2Selector,
    payload,
    constants.StarknetChainId.SN_SEPOLIA,
    nonce,
  );
  const txReceipt = await config.snProvider.getTransactionReceipt(L2TxHash);
  const blockNumber = (txReceipt as any).block_number - 1;
  myPrisma.$disconnect;
  return blockNumber;
}

export async function getL2lastProcessedUserBlock(): Promise<number> {
  const myPrisma = new PrismaClient();

  const lastL2SavedRecord = await myPrisma.l2DepositWithdrawEventsLedger.findFirst({
    orderBy: {
      createdon: 'desc',
    },
    select: {
      blockNumber: true,
    },
  });

  const blockNumber = !lastL2SavedRecord ? parseInt(process.env.L2_CURSOR_FOR_DEPOSIT_WITHDRAW_EVENTS || '1') : lastL2SavedRecord.blockNumber - 1;
  myPrisma.$disconnect;
  return blockNumber;
}

export function getNetworkConfig() {
  return CONFIG[process.env.NETWORK as keyof typeof CONFIG];
}

// If we are using DefaultSepoliaConfig, it will look into /.hstk-itachi/accounts.json -> starknet_sepolia_production
export const GLOBAL_L2_RELAYER_WALLET_PATH = process.env.L2_WALLET_PATH || '';
