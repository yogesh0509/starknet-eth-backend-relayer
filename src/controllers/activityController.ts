import { StrategyVault } from '../ContractServices';
import { AAVE, Compound } from '../strategy';
import { Address, MyBigNumber } from '@hashstackdev/itachi-sdk';
import { Request, Response } from 'express';
import { getDetailsFromStrategyVaultAddress, getNetworkConfig } from '../utils';
import { STRATEGY } from '../relayer.enum';
import { prisma } from '../extensions';
import { SPEND_TYPE } from '@prisma/client';

export class ActivityController {
  private static aave: AAVE;
  private static compound: Compound;
  private static prisma: any;

  static async init() {
    this.aave = await AAVE.getInstance();
    this.compound = new Compound();
    this.prisma = prisma;
  }

  static async getAPYByStrategy(req: Request, res: Response) {
    try {
      const strategyVaultAddress = new Address(req.params.address);
      const details = getDetailsFromStrategyVaultAddress(strategyVaultAddress);

      if (details) {
        const { dappName, tokenSymbol } = details;
        switch (dappName) {
          case STRATEGY.AAVE:
            const { apy } = await this.aave.getBalance(tokenSymbol);
            return res.status(200).send({
              APY: apy,
            });

          case STRATEGY.COMPOUND: {
            const { apy } = await this.compound.getBalance(tokenSymbol);
            return res.status(200).send({
              APY: apy,
            });
          }

          default:
            return res.status(404).send({
              msg: 'strategy_not_found',
            });
        }
      }
    } catch (error) {
      console.log(error);
      return res.status(500).send({
        msg: 'Internal server error',
      });
    }
  }

  static async getUserActivityByAddress(req: Request, res: Response) {
    try {
      const userAddress = new Address(req.params.address);
      if (!userAddress)
        return res.status(400).send({
          msg: 'missing_fields (useraddress)"',
        });

      const l2Events = await this.prisma.l2DepositWithdrawEventsLedger.findLedgerMany({
        where: {
          OR: [
            {
              receiverAddress: userAddress.address,
            },
            {
              userAddress: userAddress.address,
            },
          ],
        },
        orderBy: {
          eventTimestamp: 'desc',
        },
        select: {
          strategyName: true,
          createdon: true,
          assets: true,
          spendType: true,
          txHash: true,
          strategyVaultAddress: true,
          eventTimestamp: true,
          fundStatus: true,
          chainId: true,
        },
      });

      // Use Promise.all to handle asynchronous operations in parallel
      const result = await Promise.all(
        l2Events.map(
          async (ele: {
            strategyVaultAddress: string;
            eventTimestamp: any;
            assets: MyBigNumber;
            spendType: any;
            fundStatus: any;
            txHash: any;
            chainId: any;
          }) => {
            let apyValues = '';
            const details = getDetailsFromStrategyVaultAddress(new Address(ele.strategyVaultAddress));
            if (details) {
              const { dappName, tokenSymbol } = details;
              switch (dappName) {
                case STRATEGY.AAVE: {
                  const { apy } = await this.aave.getBalance(tokenSymbol);
                  apyValues = apy;
                  break;
                }

                case STRATEGY.COMPOUND: {
                  const { apy } = await this.compound.getBalance(tokenSymbol);
                  apyValues = apy;
                  break;
                }

                default:
                  throw new Error(`Unsupported dApp: ${dappName}`);
              }

              return {
                l2StrategyName: `H${dappName[0]}_${tokenSymbol}`,
                l2StrategyVaultAddress: ele.strategyVaultAddress,
                timestamp: ele.eventTimestamp,
                assets: Number(ele.assets?.toWeiString()),
                apy: apyValues,
                spend: ele.spendType,
                restakeStatus: ele.fundStatus,
                link: ele.txHash,
                chainId: ele.chainId,
              };
            }
            return null;
          },
        ),
      );

      const filteredResult = result.filter(item => item !== null);
      console.log(filteredResult);

      return res.status(200).send({
        data: filteredResult,
      });
    } catch (error) {
      console.log(error);
      return res.status(500).send({
        msg: 'Internal server error',
      });
    }
  }

  static async getAllStrategyDetails(req: Request, res: Response) {
    try {
      const strategyVaultAddress = getNetworkConfig()
        .L2_STRATEGY_VAULT.flatMap(vault => [...vault.AAVE, ...vault.COMPOUND]) // add other dapps
        .map(entry => entry.vaultAddress);

      const result = await Promise.all(
        strategyVaultAddress.map(async vaultAddress => {
          const vaultContract = new StrategyVault(vaultAddress);
          const details = getDetailsFromStrategyVaultAddress(new Address(vaultAddress));

          if (details) {
            const { dappName, decimals, tokenSymbol } = details;
            let tokenBalanceObj;

            switch (dappName) {
              case STRATEGY.AAVE:
                tokenBalanceObj = await this.aave.getBalance(tokenSymbol);
                break;
              case STRATEGY.COMPOUND:
                tokenBalanceObj = await this.compound.getBalance(tokenSymbol);
                break;
              default:
                throw new Error(`Unsupported dApp: ${dappName}`);
            }

            const tvl = await vaultContract.total_assets();

            return {
              l2StrategyName: `H${dappName[0]}_${tokenSymbol}`,
              dappName,
              vault_address: vaultAddress,
              apy: parseFloat(tokenBalanceObj.apy).toPrecision(6),
              tvl: MyBigNumber.fromWei(tvl, decimals),
              chain: getNetworkConfig().CHAIN_ID,
            };
          }

          return null;
        }),
      );
      // Filter out any null results
      const filteredResult = result.filter(item => item !== null);

      console.log(filteredResult);
      return res.status(200).send({
        data: filteredResult,
      });
    } catch (error) {
      return res.status(500).send({
        msg: 'Internal server error',
      });
    }
  }

  static async getUserPositions(req: Request, res: Response) {
    try {
      const userAddress = new Address(req.params.address);
      if (!userAddress)
        return res.status(400).send({
          msg: 'missing_fields (useraddress)"',
        });

      const l2Events = await this.prisma.l2DepositWithdrawEventsLedger.findLedgerMany({
        where: {
          OR: [
            {
              receiverAddress: userAddress.address,
            },
            {
              userAddress: userAddress.address,
            },
          ],
        },
        select: {
          strategyName: true,
          assets: true,
          spendType: true,
          strategyVaultAddress: true,
          chainId: true,
        },
      });

      const vaultMap = new Map<string, { finalAmount: MyBigNumber; apy: string; l2StrategyName: string; tvl: MyBigNumber }>();

      for (const event of l2Events) {
        const vaultAddress = event.strategyVaultAddress;
        const details = getDetailsFromStrategyVaultAddress(new Address(event.strategyVaultAddress));
        if (!details || !event.assets) {
          console.log(`Invalid vault address: ${vaultAddress}`);
          continue;
        }

        const { dappName, decimals, tokenSymbol } = details;
        const currentEntry = vaultMap.get(vaultAddress) || { finalAmount: new MyBigNumber(0, decimals), apy: '', tvl: new MyBigNumber(-1, decimals) };
        let updatedAmount: MyBigNumber;

        switch (event.spendType) {
          case SPEND_TYPE.DEPOSIT:
            updatedAmount = currentEntry.finalAmount.plus(event.assets);
            break;
          case SPEND_TYPE.WITHDRAWAL:
          case SPEND_TYPE.INSTANT_WITHDRAWAL:
            updatedAmount = currentEntry.finalAmount.minus(event.assets);
            break;
          default:
            throw new Error(`Unknown spend type: ${event.spendType}`);
        }

        if (!currentEntry.apy) {
          let apyValues = '';

          switch (dappName) {
            case STRATEGY.AAVE: {
              const { apy } = await this.aave.getBalance(tokenSymbol);
              apyValues = apy;
              break;
            }

            case STRATEGY.COMPOUND: {
              const { apy } = await this.compound.getBalance(tokenSymbol);
              apyValues = apy;
              break;
            }

            default:
              console.log(`dApp not supported: ${dappName}`);
              continue;
          }

          currentEntry.apy = apyValues;
        }

        if (currentEntry.tvl.eq(-1)) {
          const vaultContract = new StrategyVault(vaultAddress);
          const tvlValues = await vaultContract.total_assets();
          currentEntry.tvl = MyBigNumber.fromWei(tvlValues, decimals);
        }

        vaultMap.set(vaultAddress, {
          l2StrategyName: `H${dappName[0]}_${tokenSymbol}`,
          finalAmount: updatedAmount,
          apy: currentEntry.apy,
          tvl: currentEntry.tvl,
        });
      }

      const finalResults = Array.from(vaultMap.entries()).map(([strategyVaultAddress, { finalAmount, apy, l2StrategyName, tvl }]) => ({
        l2StrategyName,
        strategyVaultAddress,
        finalAmount,
        apy,
        tvl,
      }));

      return res.status(200).send({
        data: finalResults,
      });
    } catch (error) {
      console.log(error);
      return res.status(500).send({
        msg: 'Internal server error',
      });
    }
  }
}
