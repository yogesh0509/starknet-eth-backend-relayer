import { Address, Executor, getSepoiaDevConfig, MyBigNumber } from '@hashstackdev/itachi-sdk';
import { GLOBAL_L2_RELAYER_WALLET_PATH } from '../utils';
import { stopServer } from '../index';
import { StrategyVault } from '../ContractServices';
import { cairo, Call, CallData, Contract } from 'starknet';
import { PrismaClient } from '@prisma/client';
import erc20ABI from '../abi/L2/ERC20.abi.json';

const aaveUSDTAddress = new Address('0x2e24e3a140239c1bb3e704badd61e0ad48e676268e7b9d7367c8c15eaccdfc9');
const userAddress = new Address('0x069380ac3a70c38102c8c2183a47f7741b93d61cb9dba8de595408759308b14c');
const tokenUSDTAddress = new Address('0x02ab8758891e84b968ff11361789070c6b1af2df618d6d2f4a78b0757573c6eb');
const assets = new MyBigNumber(0.1, 6);
const config = getSepoiaDevConfig(GLOBAL_L2_RELAYER_WALLET_PATH);
// const stepRunner: StepsRunner = new StepsRunner(config);
let strategyVault: StrategyVault;
let token;
let prisma: PrismaClient;
let executor: Executor;
let mainInstance: any;

beforeAll(async () => {
  // mainInstance = await startServer();
  prisma = new PrismaClient();
  strategyVault = new StrategyVault(aaveUSDTAddress.address);
  token = new Contract(erc20ABI, tokenUSDTAddress.address, config.snProvider as any);
  executor = new Executor(config, 'admin');
});

afterAll(async () => {
  await stopServer();
});

describe('INTEGRATION TESTS [NETWORK -> SEPOLIA]', () => {
  it('deposit', async () => {
    const amount = cairo.uint256(assets.toWeiString());

    const call = buildMethod(tokenUSDTAddress.address, 'approve', [aaveUSDTAddress.address, amount], ['spender', 'amount']);
    await executor.execute([call]);

    const result = await strategyVault.deposit(amount, userAddress.address);
    if (!result) {
      return;
    }
    await delay(10000);
    const newRecord = await prisma.l2DepositWithdrawEventsLedger.findFirst({
      where: {
        txHash: new Address(result).address,
      },
    });

    console.log(newRecord);
    // await stepRunner.executeAsync<Promise<void>>({
    //   name: `deposit`,
    //   runner: () => new Promise<void>((resolve, reject) => resolve()),
    //   getter: () => new Promise<void>((resolve, reject) => resolve()),
    // });
    expect(newRecord).toBeTruthy();
  });
});

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function buildMethod(contractAddr: string, functionName: string, params: any[], args: string[]): Call {
  if (params.length !== args.length) {
    throw new Error('Error::Invalid Function Signature');
  }

  const paramObj: { [key: string]: string } = {};
  params.forEach((param, index) => {
    paramObj[args[index]] = param;
  });

  return {
    contractAddress: contractAddr,
    entrypoint: functionName,
    calldata: CallData.compile(paramObj),
  };
}
