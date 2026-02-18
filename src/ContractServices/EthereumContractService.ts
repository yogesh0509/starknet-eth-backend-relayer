// =====================================================
// Ethereum Contract Services
// =====================================================
// - To interact with contracts on ETH network
// =====================================================

require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { Contract, InterfaceAbi, JsonRpcProvider, Provider, TransactionReceipt, Wallet } from 'ethers6';

/**
 * @class EthereumContractService
 * @description For interacting with ethereum side of contracts
 */
export class EthereumContractService {
  readonly providerL1: Provider;
  readonly signerL1: Wallet;

  constructor() {
    if (process.env.NODE_URL_ETH && process.env.P_KEY_ETH) {
      const node_url = process.env.NODE_URL_ETH;
      const P_KEY = process.env.P_KEY_ETH;
      this.providerL1 = new JsonRpcProvider(node_url);
      this.signerL1 = new Wallet(P_KEY, this.providerL1);
    } else {
      throw new Error('Invalid or missing private key and node url!!');
    }
  }

  /**
   * @function readContract
   * @param contractAddress
   * @param method
   * @param params
   * @param abi
   * @returns contract call data
   */
  readContract = async (contractAddress: string, method: string, params: string[], abi: InterfaceAbi) => {
    const contract = new Contract(contractAddress, abi, this.providerL1);
    if (params.length === 0) {
      const res = await contract[method]();
      return res;
    } else {
      const res = await contract[method](...params);
      return res;
    }
  };

  /**
   * @function writeContract
   * @param contractAddress
   * @param method
   * @param abi
   * @param params
   * @param value
   * @returns contract call data
   */
  writeContract = async (
    contractAddress: string,
    method: string,
    abi: InterfaceAbi,
    params: any[] | string,
    value: any = 0,
  ): Promise<TransactionReceipt | null> => {
    const contract = new Contract(contractAddress, abi, this.signerL1);
    contract.connect(this.signerL1);

    let attempt = 0;

    while (attempt < 3) {
      try {
        attempt++;
        console.log(`🚧 Attempt ${attempt}: Waiting for contract method execution...`);

        let call: any;
        if (params.length === 0) {
          call = await contract[method]();
        } else {
          call = await contract[method](...params, { value: value });
        }

        console.log('🚧 Method execution complete. Waiting for transaction confirmation...');
        const tx = await this.providerL1.waitForTransaction(call.hash);

        console.log('✅ Tx settled: ', tx?.hash);
        return tx;
      } catch (error) {
        console.log(`Attempt ${attempt} failed with error:`, error);

        if (attempt >= 3) {
          console.log('💀 All retry attempts failed!!');
          throw error;
        }

        console.log('🚧 Retrying...');
      }
    }
    return null;
  };
}

// ? ===========================
// ? dlya testa
// ? ===========================
if (require.main === module) {
  const main = async () => {
    const serv = new EthereumContractService();
    const contractAddress = '0x03e5a2c1314ebc306F271628244DCb3B45E57c39'; // TEST ADDRESSS

    console.log('signerL1 ADDRESS: ', serv.signerL1.address);

    const ABI = [
      {
        inputs: [
          {
            internalType: 'uint256',
            name: 'num',
            type: 'uint256',
          },
          {
            internalType: 'address',
            name: '_addr',
            type: 'address',
          },
        ],
        name: 'store',
        outputs: [],
        stateMutability: 'nonpayable',
        type: 'function',
      },
      {
        inputs: [],
        name: 'retrieve',
        outputs: [
          {
            internalType: 'uint256',
            name: '',
            type: 'uint256',
          },
          {
            internalType: 'address',
            name: '',
            type: 'address',
          },
        ],
        stateMutability: 'view',
        type: 'function',
      },
    ];

    const call = await serv.writeContract(contractAddress, 'store', JSON.stringify(ABI), ['10', '0x03e5a2c1314ebc306F271628244DCb3B45E57c39']);
    console.log(call);

    const res = await serv.readContract(contractAddress, 'retrieve', [], ABI);
    console.log(res);
  };

  main()
    .then(() => {
      console.log('Test script ran successfully ☑️');
    })
    .catch(error => {
      console.log(error);
    });
}
