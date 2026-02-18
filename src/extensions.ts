// =========================================================================
// Prisma extensions
// =========================================================================
// - Internal converion between MyBigNumber and String for shares and assets
// =========================================================================

import { Prisma, PrismaClient } from '@prisma/client';
import { MyBigNumber } from '@hashstackdev/itachi-sdk';
import { getTokenDecimalsFromL1Address } from './utils';

type ModifyDeep<T, R> = T extends (infer U)[]
  ? ModifyDeep<U, R>[]
  : T extends object
    ? {
        [P in keyof T]: P extends keyof R ? (R[P] extends undefined ? never : R[P]) : T[P];
      }
    : T;

type AddMyBigNumberFields<T> = ModifyDeep<
  T,
  {
    assets: MyBigNumber;
    shares: MyBigNumber;
  }
>;

export const prisma = new PrismaClient().$extends({
  model: {
    $allModels: {
      async createLedger<T>(
        this: T,
        args: Omit<Prisma.Args<T, 'create'>, 'data'> & {
          data: Omit<Prisma.Args<T, 'create'>['data'], 'assets' | 'shares'> & {
            assets?: MyBigNumber;
            shares?: MyBigNumber;
          };
        },
      ) {
        const transformedData = {
          ...args.data,
          ...(args.data.assets && { assets: args.data.assets.toWeiString() }),
          ...(args.data.shares && { shares: args.data.shares.toWeiString() }),
        };
        return (Prisma.getExtensionContext(this) as any).create({
          ...args,
          data: transformedData,
        });
      },

      async createLedgerMany<T>(
        this: T,
        args: Omit<Prisma.Args<T, 'createMany'>, 'data'> & {
          data: Array<
            Omit<Prisma.Args<T, 'create'>['data'], 'assets' | 'shares'> & {
              assets?: MyBigNumber;
              shares?: MyBigNumber;
            }
          >;
        },
      ) {
        const transformedData = args.data.map(item => ({
          ...item,
          ...(item.assets && { assets: item.assets.toWeiString() }),
          ...(item.shares && { shares: item.shares.toWeiString() }),
        }));
        return (Prisma.getExtensionContext(this) as any).createMany({
          ...args,
          data: transformedData,
        });
      },

      async updateLedger<T>(
        this: T,
        args: Omit<Prisma.Args<T, 'update'>, 'data'> & {
          data: Omit<Prisma.Args<T, 'update'>['data'], 'assets' | 'shares'> & {
            assets?: MyBigNumber;
            shares?: MyBigNumber;
          };
        },
      ) {
        // TODO? { where } should also convert from MyBigNumber internally
        const transformedData = {
          ...args.data,
          ...(args.data.assets && { assets: args.data.assets.toWeiString() }),
          ...(args.data.shares && { shares: args.data.shares.toWeiString() }),
        };
        return (Prisma.getExtensionContext(this) as any).update({
          ...args,
          data: transformedData,
        });
      },

      async updateLedgerMany<T>(
        this: T,
        args: Omit<Prisma.Args<T, 'updateMany'>, 'data'> & {
          data: Omit<Prisma.Args<T, 'updateMany'>['data'], 'assets' | 'shares'> & {
            assets?: MyBigNumber;
            shares?: MyBigNumber;
          };
        },
      ) {
        const transformedData = {
          ...args.data,
          ...(args.data.assets && { assets: args.data.assets.toWeiString() }),
          ...(args.data.shares && { shares: args.data.shares.toWeiString() }),
        };
        return (Prisma.getExtensionContext(this) as any).updateMany({
          ...args,
          data: transformedData,
        });
      },

      async findLedgerFirst<T, A extends Prisma.Args<T, 'findFirst'>>(
        this: T,
        args: A,
      ): Promise<
        | (Prisma.Result<T, A, 'findFirst'> & {
            assets?: MyBigNumber;
            shares?: MyBigNumber;
          })
        | null
      > {
        const context = Prisma.getExtensionContext(this) as unknown as {
          findFirst: (args: A & { select: { l1tokenAddress: true } }) => Promise<any>;
        };
        const argsWithL1TokenAddress = {
          ...args,
          select: { ...args.select, l1tokenAddress: true },
        } as A & { select: { l1tokenAddress: true } };
        const record = await context.findFirst(argsWithL1TokenAddress);

        if (!record) return null;

        const l1TokenAddress = record.l1tokenAddress;
        const decimals = getTokenDecimalsFromL1Address(l1TokenAddress);
        if (!decimals) {
          return null;
        }
        const result: any = {};
        for (const key in record) {
          if (key === 'l1tokenAddress' && !args.select?.[key]) {
            continue;
          }
          if (key === 'assets' && record[key]) {
            result[key] = MyBigNumber.fromWei(record[key], decimals);
          } else if (key === 'shares' && record[key]) {
            result[key] = MyBigNumber.fromWei(record[key], decimals);
          } else {
            result[key] = record[key];
          }
        }
        return result;
      },

      async findLedgerUnique<T, A extends Prisma.Args<T, 'findUnique'>>(
        this: T,
        args: A,
      ): Promise<
        | (Prisma.Result<T, A, 'findUnique'> & {
            assets?: MyBigNumber;
            shares?: MyBigNumber;
          })
        | null
      > {
        const context = Prisma.getExtensionContext(this) as unknown as {
          findUnique: (args: A & { select: { l1tokenAddress: true } }) => Promise<any>;
        };
        const argsWithL1TokenAddress = {
          ...args,
          select: { ...args.select, l1tokenAddress: true },
        } as A & { select: { l1tokenAddress: true } };
        const record = await context.findUnique(argsWithL1TokenAddress);

        if (!record) return null;

        const l1TokenAddress = record.l1tokenAddress;
        const decimals = getTokenDecimalsFromL1Address(l1TokenAddress);
        if (!decimals) {
          return null;
        }
        const result: any = {};
        for (const key in record) {
          if (key === 'l1tokenAddress' && !args.select?.[key]) {
            continue;
          }
          if (key === 'assets' && record[key]) {
            result[key] = MyBigNumber.fromWei(record[key], decimals);
          } else if (key === 'shares' && record[key]) {
            result[key] = MyBigNumber.fromWei(record[key], decimals);
          } else {
            result[key] = record[key];
          }
        }
        return result;
      },

      async findLedgerMany<T, A extends Prisma.Args<T, 'findMany'>>(
        this: T,
        args: A,
      ): Promise<AddMyBigNumberFields<Prisma.Result<T, A, 'findMany'>>> {
        const context = Prisma.getExtensionContext(this) as unknown as {
          findMany: (args: A & { select: { l1tokenAddress: true } }) => Promise<any[]>;
        };
        const argsWithL1TokenAddress = {
          ...args,
          select: { ...args.select, l1tokenAddress: true },
        } as A & { select: { l1tokenAddress: true } };

        const records = await context.findMany(argsWithL1TokenAddress);

        const modifiedRecords = records.map(record => {
          const l1TokenAddress = record.l1tokenAddress;
          const decimals = getTokenDecimalsFromL1Address(l1TokenAddress);
          if (!decimals) {
            return record;
          }
          const result: Record<string, any> = {};
          for (const key in record) {
            if (key === 'l1tokenAddress' && !args.select?.[key]) {
              continue;
            }
            if (key === 'assets' && record[key]) {
              result[key] = MyBigNumber.fromWei(record[key], decimals);
            } else if (key === 'shares' && record[key]) {
              result[key] = MyBigNumber.fromWei(record[key], decimals);
            } else {
              result[key] = record[key];
            }
          }
          return result;
        });

        return modifiedRecords as AddMyBigNumberFields<Prisma.Result<T, A, 'findMany'>>;
      },
    },
  },
});

if (require.main === module) {
  async function main() {
    // Insert data
    try {
      // const newRecord = await prisma.l2DepositWithdrawEventsLedger.createLedger({
      //   data: {
      //     chainId: '0xaa36a7',
      //     userAddress: '0x69380ac3a70c38102c8c2183a47f7741b93d61cb9dba8de595408759308b14c',
      //     assets: MyBigNumber.fromWei(1791104, 6),
      //     shares: MyBigNumber.fromWei(1791104, 6),
      //     l2tokenAddress: new Address('0x053b40a647cedfca6ca84f542a0fe36736031905a9639a7f19a3c1e66bfd5080').address,
      //     l1tokenAddress: getAddress('0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'),
      //     strategyAddress: getAddress('0xAec1F48e02Cfb822Be958B68C7957156EB3F0b6e'),
      //     strategyVaultAddress: '0x337dc35aecb338ff304a25e0b80220e808943ca14fd668a82a413f6a207b37',
      //     receiverAddress: '',
      //     strategyName: 'AAVE',
      //     batchId: 6,
      //     spendType: SPEND_TYPE.WITHDRAWAL,
      //     fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
      //     blockNumber: 147954,
      //     txIndex: 0,
      //     txHash: '',
      //     eventIndex: 0,
      //     eventTimestamp: '',
      //   },
      // });
      // const updateRecord = await prisma.l2DepositWithdrawEventsLedger.updateLedger(
      //   {
      //     where: {
      //       id: 3,
      //       batchId: 6
      //     },
      //     data: {
      //       receiverAddress: "0x0335570140e38461857293a0cd9e6c407922c79b5e78492b91b2c4b8cbbd1893"
      //     }
      //   }
      // )
      // const newRecord = await prisma.l1StrategyLedger.createLedgerMany({
      //   data: [
      //     {
      //       assets: new MyBigNumber(20, 6),
      //       shares: new MyBigNumber(20, 6),
      //       l1tokenAddress: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
      //       dappAddress: "aTokenAddress",
      //       strategyAddress: "",
      //       strategyVaultAddress: "",
      //       batchId: 1,
      //       spendType: SPEND_TYPE.DEPOSIT,
      //       blockNumber: 1,
      //     },
      //     {
      //       assets: new MyBigNumber(20, 6),
      //       shares: new MyBigNumber(20, 6),
      //       l1tokenAddress: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
      //       dappAddress: "aTokenAddress",
      //       strategyAddress: "",
      //       strategyVaultAddress: "",
      //       batchId: 1,
      //       spendType: SPEND_TYPE.DEPOSIT,
      //       blockNumber: 1,
      //     }
      //   ]
      // })
      // console.log('Record created:', newRecord);
    } catch (error) {
      console.error('Error creating record:', error);
    }

    // Fetch data
    try {
      const data2 = await prisma.l1StrategyLedger.findLedgerMany({
        select: {
          assets: true,
          batchId: true,
        },
      });
      console.log('Fetched data:', data2);
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      await prisma.$disconnect();
    }
  }
  main();
}
