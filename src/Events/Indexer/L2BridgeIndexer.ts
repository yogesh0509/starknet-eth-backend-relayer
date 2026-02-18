require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });
import { getAddress } from 'ethers6';
import { uint256 } from 'starknet';
import { FUNDS_STATUS, SPEND_TYPE } from '@prisma/client';
import { Filter, StarkNetCursor, v1alpha2, FieldElement } from '@apibara/starknet';
import { Address, MyBigNumber } from '@hashstackdev/itachi-sdk';
import { getL2lastProcessedBridgeBlock, formatHex } from '../../utils';
import { L2Indexer } from './L2Indexer';
import { L2_EVENT_TYPE } from '../../relayer.enum';
import { AAVE } from '../../strategy';

interface EventParams {
  amount: MyBigNumber;
  chainId: string;
  strategyAddress: string;
  batchId: number;
}

interface EventType {
  name: string;
  expectedLength: number;
}

export class L2BridgeIndexer extends L2Indexer {
  protected filters!: Uint8Array;
  TOKEN: any;
  readonly VAULT_FACTORY_ADDRESS: Address;

  constructor(aave: AAVE) {
    super(L2_EVENT_TYPE.L2_BRIDGE, aave);
    this.VAULT_FACTORY_ADDRESS = new Address(this.getNetworkConfig().VAULT_FACTORY_ADDRESS);
    console.log('>>>> LISTENING BRIDGE EVENTS!! \n\n');
  }

  protected async configureApibara() {
    const bridgeAddress = this.getNetworkConfig().STARKGATE.map(item => FieldElement.fromBigInt(item.l2_bridge_address));
    const key = FieldElement.fromBigInt(BigInt(this.getNetworkConfig().L2_EVENT_HEX.STARKGATE_L1_TO_L2_BRIDGE_TRANSFER));

    const filter = Filter.create().withHeader({ weak: false });
    bridgeAddress.forEach(addr => filter.addEvent(ev => ev.withFromAddress(addr).withKeys([key])));
    this.filters = filter.encode();

    const lastBlock = await getL2lastProcessedBridgeBlock();
    this.apiBaraclient.configure({
      filter: this.filters,
      batchSize: 1,
      cursor: StarkNetCursor.createWithBlockNumber(lastBlock),
      finality: 'DATA_STATUS_ACCEPTED',
    });
  }

  protected async handleEvent(header: v1alpha2.IBlockHeader, event: v1alpha2.IEvent, receipt: v1alpha2.ITransactionReceipt) {
    if (
      !event.data ||
      !header ||
      !event.keys ||
      event.keys.length !== 4 ||
      getAddress(formatHex(FieldElement.toHex(event.keys[1]))) !== this.getNetworkConfig().L1_EOA_WALLET_ADDRESS ||
      !this.VAULT_FACTORY_ADDRESS.eq(formatHex(FieldElement.toHex(event.keys[3])))
    ) {
      return null;
    }

    console.log('✅ DEPOSIT_WITH_MESSAGE_HANDELED EVENT RECEIVED!!');

    const l1tokenAddress = event.keys[2];
    this.TOKEN = this.getNetworkConfig().STARKGATE.find(item => getAddress(formatHex(FieldElement.toHex(l1tokenAddress))) === item.l1_token_address);
    const eventKey = formatHex(FieldElement.toHex(event.keys[0]));
    const eventType = this.getEventType(eventKey);
    if (!eventType) return;

    const eventParams = this.extractEventParams(event.data, eventType);
    if (!eventParams) return;

    const alreadySaved = await this.checkIfEventExists(eventParams.batchId, eventParams.strategyAddress);
    if (alreadySaved) {
      console.log(`>>>> Event already captured with txnHash ${alreadySaved.txnHash}`);
      return;
    }

    await this.processEvent(eventParams, eventType);
  }

  private getEventType(eventKey: string): EventType {
    const eventMap = {
      [this.getNetworkConfig().L2_EVENT_HEX.STARKGATE_L1_TO_L2_BRIDGE_TRANSFER]: {
        name: 'BRIDGE_WITHDRAWAL_L1_TO_L2',
        expectedLength: 6,
      },
    };
    return eventMap[eventKey];
  }

  private extractEventParams(data: v1alpha2.IFieldElement[], eventType: EventType): EventParams | null {
    if (data.length !== eventType.expectedLength) {
      console.log(`❌ Not processing the ${eventType.name} event. Expected ${eventType.expectedLength} params, but received: ${data.length}`);
      return null;
    }

    const amount = MyBigNumber.fromWei(
      uint256.uint256ToBN({
        low: FieldElement.toBigInt(data[0]),
        high: FieldElement.toBigInt(data[1]),
      }),
      this.TOKEN.decimals,
    );

    const chainId = formatHex(FieldElement.toHex(data[3]));
    const strategyAddress = getAddress(formatHex(FieldElement.toHex(data[4])));
    const batchId = Number(FieldElement.toBigInt(data[5]));

    return {
      amount,
      chainId,
      strategyAddress,
      batchId,
    };
  }

  private async processEvent(params: EventParams, eventType: EventType) {
    switch (eventType.name) {
      case 'BRIDGE_WITHDRAWAL_L1_TO_L2': {
        // find all users who reqested a withdrawal -> check their deposit values
        // const users: IL2DepositWithdrawEventsLedger[] = await this.prisma.l2DepositWithdrawEventsLedger.findLedgerMany({
        //   where: {
        //     chainId: params.chainId,
        //     l2tokenAddress: this.TOKEN.l2_token_address,
        //     l1tokenAddress: this.TOKEN.l1_token_address,
        //     spendType: SPEND_TYPE.WITHDRAWAL,
        //     fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
        //   },
        //   select: {
        //     receiverAddress: true,
        //     batchId: true,
        //     shares: true,
        //   },
        // });

        // group share values with respect to batchId to find batchId of current bridge transfer.
        // There will be multiple users with withdrawal request of same batch ID.
        // const assetsSumByBatchId = users.reduce(
        //   (acc, user) => {
        //     const batchId = user.batchId;
        //     if (!acc[batchId]) {
        //       acc[batchId] = new MyBigNumber(0, this.TOKEN.decimals);
        //     }
        //     acc[batchId] = acc[batchId].plus(user.shares ?? new MyBigNumber(0, this.TOKEN.decimals));
        //     return acc;
        //   },
        //   {} as Record<number, MyBigNumber>,
        // );

        // let bridgedBatchID: number = -1;
        // for (const [batchId, shares] of Object.entries(assetsSumByBatchId)) {
        //   if (shares.isEqualTo(params.amount)) {
        //     bridgedBatchID = Number(batchId);
        //     break;
        //   }
        // }

        // if (bridgedBatchID === -1) {
        //   console.log('Total Request withdrawal amount is not equal to funds bridged from L1 -> L2!!!');
        //   return;
        // }

        const l2tokenAddress = new Address(this.TOKEN.l2_token_address);
        const l1tokenAddress = getAddress(this.TOKEN.l1_token_address);

        // UPDATE STATUS
        await this.prisma.l2DepositWithdrawEventsLedger.updateMany({
          where: {
            chainId: params.chainId,
            l2tokenAddress: l2tokenAddress.address,
            l1tokenAddress,
            strategyAddress: params.strategyAddress,
            batchId: params.batchId,
            spendType: SPEND_TYPE.WITHDRAWAL,
            fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
          },
          data: {
            fundStatus: FUNDS_STATUS.L2VAULT,
          },
        });

        await this.prisma.l1tol2WithdrawBatch.updateLedger({
          where: {
            batchId_strategyAddress: {
              batchId: params.batchId,
              strategyAddress: params.strategyAddress,
            },
            fundStatus: FUNDS_STATUS.BRIDGE_INITIATED,
          },
          data: {
            fundStatus: FUNDS_STATUS.L2VAULT,
          },
        });

        await this.L2EventProcessor.processPendingUnclaimedTransaction(params.chainId, l2tokenAddress.address, l1tokenAddress, params.batchId);
        break;
      }
      default:
        console.log(`❌ Unknown event type: ${eventType.name}`);
        return;
    }
  }

  private async checkIfEventExists(batchId: number, strategyAddress: string) {
    const tx = await this.prisma.l1tol2WithdrawBatch.findFirst({
      where: {
        batchId: batchId,
        strategyAddress,
        fundStatus: FUNDS_STATUS.L2VAULT,
      },
      select: {
        txnHash: true,
      },
    });
    return tx;
  }
}
