// ======================================================================
// Bridge Contract Services
// ======================================================================
// - To interact with Hashstack starknet contracts on L1 -> STRK bridges
// ======================================================================

require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { TransactionReceipt } from 'ethers6';
import { EthereumContractService } from './EthereumContractService';

/**
 * @class BASE BRIDGE CLASS
 * @description To withdraw funds from l1 to l2.
 */
export default abstract class Bridge extends EthereumContractService {
  constructor(symbol: string) {
    super();
    console.log(`>>>> [Bridge] : ${symbol} bridge init 🟢`);
  }

  public abstract bridgeUserWithdrawal(
    bridgeAddress: string,
    tokenAddress: string,
    amount: bigint,
    batchId: number,
    strategyL1Address: string,
  ): Promise<TransactionReceipt | null>;
}
