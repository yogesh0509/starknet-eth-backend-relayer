/***
 * L2 Events Indexer
 * Listen to L2 Vault Factory Events
 */
require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });
import { uint256 } from 'starknet';
import { FUNDS_STATUS, SPEND_TYPE } from '@prisma/client';
import { Filter, StarkNetCursor, v1alpha2, FieldElement } from '@apibara/starknet';
import { Address, MyBigNumber } from '@hashstackdev/itachi-sdk';

import { formatHex } from '../../utils';
import { L2_EVENT_TYPE } from '../../relayer.enum';
import { L2Indexer } from './L2Indexer';
import { getDetailsFromStrategyVaultAddress, getL2lastProcessedUserBlock } from '../../utils';
import { getAddress } from 'ethers6';
import { AAVE } from '../../strategy';

interface EventParams {
  chain_id: string;
  strategyAddress: string;
  strategyVaultAddress: Address;
  senderAddress: Address;
  receiverAddress: Address;
  ownerAddress?: Address;
  l1_token_address: string;
  l2_token_address: Address;
  decimals: number;
  dappName: string;
  assets: MyBigNumber;
  shares: MyBigNumber;
  batch_id: number;
}

interface EventType {
  name: string;
  expectedLength: number;
  spendType: SPEND_TYPE;
  fundStatus: FUNDS_STATUS;
}

/**
 * @class L2Indexer
 */

export class L2VaultFactoryIndexer extends L2Indexer {
  readonly VAULT_FACTORY_ADDRESS: Address;
  protected filters!: Uint8Array;

  constructor(aave: AAVE) {
    super(L2_EVENT_TYPE.VAULT_FACTORY, aave);
    this.VAULT_FACTORY_ADDRESS = new Address(this.getNetworkConfig().VAULT_FACTORY_ADDRESS);
    console.log('>>>> LISTENING VAULT FACTORY EVENTS!! \n\n');
  }

  protected async configureApibara() {
    const events = [
      this.getNetworkConfig().L2_EVENT_HEX.DEPOSIT,
      this.getNetworkConfig().L2_EVENT_HEX.REQUEST_WITHDRAWAL,
      this.getNetworkConfig().L2_EVENT_HEX.INSTANT_WITHDRAWAL,
    ].map(e => FieldElement.fromBigInt(BigInt(e)));

    const parsedVaultFactoryAddress = FieldElement.fromBigInt(this.VAULT_FACTORY_ADDRESS.address);
    const filter = Filter.create().withHeader({ weak: false });
    events.forEach(event => filter.addEvent(ev => ev.withFromAddress(parsedVaultFactoryAddress).withKeys([event])));
    this.filters = filter.encode();

    const lastBlock: number = await getL2lastProcessedUserBlock();

    this.apiBaraclient.configure({
      filter: this.filters,
      batchSize: 1,
      cursor: StarkNetCursor.createWithBlockNumber(lastBlock), // It will start looking for lastBlock + 1  block
      finality: 'DATA_STATUS_ACCEPTED',
    });
  }

  protected async handleEvent(header: v1alpha2.IBlockHeader, event: v1alpha2.IEvent, receipt: v1alpha2.ITransactionReceipt) {
    if (!event.keys || !event.data || !event.index || !header) return null;

    const eventKey = formatHex(FieldElement.toHex(event.keys[0]));
    const eventType = this.getEventType(eventKey);

    const blockNumber = Number(header.blockNumber);
    const eventIndex = Number(event.index);
    const txIndex = Number(receipt.transactionIndex);
    const eventTimestamp = String(header.timestamp?.seconds?.toString());
    const txHash = String(FieldElement.toHex(receipt.transactionHash ?? FieldElement.fromBigInt(BigInt(0))));

    if (!eventType) {
      console.log(`❌ Unknown event type: ${eventType}`);
    }

    const eventParams = this.extractEventParams(event.data, eventType);
    if (!eventParams) return;

    const alreadySaved = await this.checkIfEventExists(blockNumber, txIndex, eventIndex, eventParams.strategyVaultAddress, eventType.spendType);
    if (alreadySaved) {
      console.log(`>>>> Event already captured with txnHash ${alreadySaved.txHash}`);
      return;
    }

    await this.processEvent(blockNumber, eventIndex, txIndex, eventTimestamp, txHash, eventParams, eventType);
  }

  private getEventType(eventKey: string): EventType {
    const eventMap = {
      [this.getNetworkConfig().L2_EVENT_HEX.DEPOSIT]: {
        name: 'DEPOSIT',
        expectedLength: 11,
        spendType: SPEND_TYPE.DEPOSIT,
        fundStatus: FUNDS_STATUS.L2VAULT,
      },
      [this.getNetworkConfig().L2_EVENT_HEX.REQUEST_WITHDRAWAL]: {
        name: 'WITHDRAWAL',
        expectedLength: 12,
        spendType: SPEND_TYPE.WITHDRAWAL,
        fundStatus: FUNDS_STATUS.DEPOSITED_ON_L1_STRATEGY,
      },
      [this.getNetworkConfig().L2_EVENT_HEX.INSTANT_WITHDRAWAL]: {
        name: 'INSTANT_WITHDRAWAL',
        expectedLength: 12,
        spendType: SPEND_TYPE.INSTANT_WITHDRAWAL,
        fundStatus: FUNDS_STATUS.WITHDRAWAL_COMPLETED,
      },
    };
    return eventMap[eventKey];
  }

  private extractEventParams(data: v1alpha2.IFieldElement[], eventType: EventType): EventParams | null {
    if (data.length !== eventType.expectedLength) {
      console.log(`❌ Not processing the ${eventType.name} event. Expected ${eventType.expectedLength} params, but received: ${data.length}`);
      return null;
    }

    switch (eventType.name) {
      case 'DEPOSIT': {
        console.log('✅ DEPOSIT EVENT RECEIVED!! \n');

        // Deposit Event Structure:
        //   - chain_id: u32                    // Chain ID of the network where the event occurred
        //   - strategy: felt252                // Strategy identifier associated with the deposit
        //   - vault: ContractAddress           // Address of the vault contract where the assets are deposited
        //   - caller: ContractAddress          // Address of the contract or user initiating the deposit
        //   - receiver: ContractAddress        // Address of the recipient receiving the shares for the deposited assets
        //   - assets: u256                     // Amount of assets being deposited (in uint256 format)
        //   - shares: u256                     // Amount of shares issued in exchange for the deposited assets (in uint256 format)
        //   - current_reserves: u256           // Current reserves of the vault after the deposit (in uint256 format)

        const strategyVaultAddress = new Address(FieldElement.toHex(data[2]));
        const details = getDetailsFromStrategyVaultAddress(strategyVaultAddress);
        if (!details) {
          return null;
        }

        const { l1_token_address, l2_token_address, decimals, dappName } = details;

        const assets = MyBigNumber.fromWei(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[5]),
            high: FieldElement.toBigInt(data[6]),
          }),
          decimals,
        );

        const shares = MyBigNumber.fromWei(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[7]),
            high: FieldElement.toBigInt(data[8]),
          }),
          decimals,
        );

        return {
          chain_id: formatHex(FieldElement.toHex(data[0])),
          strategyAddress: formatHex(FieldElement.toHex(data[1])),
          strategyVaultAddress,
          senderAddress: new Address(FieldElement.toHex(data[3])), // caller
          receiverAddress: new Address(FieldElement.toHex(data[4])), // receiver
          l1_token_address,
          l2_token_address,
          decimals,
          dappName,
          assets,
          shares,
          batch_id: -1, // deposit batch id is -1
        };
      }
      case 'WITHDRAWAL': {
        console.log('✅ WITHDRAWAL EVENT RECEIVED!! \n');

        // RequestWithdrawal Event Structure:
        //   - chain_id: u32                    // Chain ID of the network where the event occurred
        //   - strategy: felt252                // Strategy identifier associated with the withdrawal request
        //   - vault: ContractAddress           // Address of the vault contract from where the assets are being withdrawn
        //   - caller: ContractAddress          // Address of the contract or user initiating the withdrawal request
        //   - receiver: ContractAddress        // Address of the recipient receiving the withdrawn assets
        //   - owner: ContractAddress           // Address of the owner of the assets being withdrawn
        //   - assets: u256                     // Amount of assets requested for withdrawal (in uint256 format)
        //   - shares: u256                     // Amount of shares being withdrawn (in uint256 format)
        //   - batch_id: u256                   // Identifier for the batch of the withdrawal request (in uint256 format)

        const strategyVaultAddress = new Address(FieldElement.toHex(data[2]));
        const details = getDetailsFromStrategyVaultAddress(strategyVaultAddress);
        if (!details) {
          return null;
        }

        const { l1_token_address, l2_token_address, decimals, dappName } = details;

        const assets = MyBigNumber.fromWei(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[6]),
            high: FieldElement.toBigInt(data[7]),
          }),
          decimals,
        );

        const shares = MyBigNumber.fromWei(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[8]),
            high: FieldElement.toBigInt(data[9]),
          }),
          decimals,
        );

        const batch_id = Number(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[10]),
            high: FieldElement.toBigInt(data[11]),
          }),
        );

        return {
          chain_id: formatHex(FieldElement.toHex(data[0])),
          strategyAddress: formatHex(FieldElement.toHex(data[1])),
          strategyVaultAddress,
          senderAddress: new Address(FieldElement.toHex(data[3])), // caller
          receiverAddress: new Address(FieldElement.toHex(data[4])), // receiver
          ownerAddress: new Address(FieldElement.toHex(data[5])),
          l1_token_address,
          l2_token_address,
          decimals,
          dappName,
          assets,
          shares,
          batch_id,
        };
      }
      case 'INSTANT_WITHDRAWAL': {
        console.log('✅ INSTANT WITHDRAWAL EVENT RECEIVED!! \n');

        // InstantWithdrawal Event Structure:
        //   - chain_id: u32                    // Chain ID of the network where the event occurred
        //   - strategy: felt252                // Strategy identifier associated with the instant withdrawal
        //   - vault: ContractAddress           // Address of the vault contract from where the assets are being withdrawn
        //   - caller: ContractAddress          // Address of the contract or user initiating the instant withdrawal
        //   - receiver: ContractAddress        // Address of the recipient receiving the withdrawn assets
        //   - owner: ContractAddress           // Address of the owner of the assets being withdrawn
        //   - shares: u256                     // Amount of shares being withdrawn (in uint256 format)
        //   - assets: u256                     // Amount of assets being withdrawn (in uint256 format)
        //   - current_reserves: u256           // Current reserves of the vault after the instant withdrawal (in uint256 format)

        const strategyVaultAddress = new Address(FieldElement.toHex(data[2]));
        const details = getDetailsFromStrategyVaultAddress(strategyVaultAddress);
        if (!details) {
          return null;
        }

        const { l1_token_address, l2_token_address, decimals, dappName } = details;
        const shares = MyBigNumber.fromWei(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[6]),
            high: FieldElement.toBigInt(data[7]),
          }),
          decimals,
        );

        const assets = MyBigNumber.fromWei(
          uint256.uint256ToBN({
            low: FieldElement.toBigInt(data[8]),
            high: FieldElement.toBigInt(data[9]),
          }),
          decimals,
        );

        return {
          chain_id: formatHex(FieldElement.toHex(data[0])),
          strategyAddress: formatHex(FieldElement.toHex(data[1])),
          strategyVaultAddress,
          senderAddress: new Address(FieldElement.toHex(data[3])), // caller
          receiverAddress: new Address(FieldElement.toHex(data[4])), // receiver
          ownerAddress: new Address(FieldElement.toHex(data[5])),
          l1_token_address,
          l2_token_address,
          decimals,
          dappName,
          assets,
          shares,
          batch_id: -1,
        };
      }
      default:
        console.log(`❌ Unknown event type: ${eventType.name}`);
        return null;
    }
  }

  private async processEvent(
    blockNumber: number,
    eventIndex: number,
    txIndex: number,
    eventTimestamp: string,
    txHash: string,
    params: EventParams,
    eventType: EventType,
  ) {
    const newRecord = await this.prisma.l2DepositWithdrawEventsLedger.createLedger({
      data: {
        chainId: params.chain_id,
        userAddress: params.senderAddress.address,
        assets: params.assets,
        l1tokenAddress: params.l1_token_address,
        l2tokenAddress: params.l2_token_address.address,
        strategyName: params.dappName,
        strategyAddress: getAddress(params.strategyAddress),
        strategyVaultAddress: params.strategyVaultAddress.address,
        receiverAddress: params.receiverAddress.address,
        shares: params.shares,
        batchId: params.batch_id,
        eventTimestamp,
        blockNumber,
        txIndex,
        txHash,
        eventIndex,
        spendType: eventType.spendType,
        fundStatus: eventType.fundStatus,
      },
    });

    console.log(newRecord);

    switch (eventType.name) {
      case 'DEPOSIT': {
        console.log('>>>> New Deposit Event stored');
        await this.L2EventProcessor.checkForDepositBatchAndProcessIt(params.l2_token_address);
        break;
      }
      case 'WITHDRAWAL': {
        console.log('>>>> New Request withdrawal event is stored');
        this.L2EventProcessor.checkForWithdrawBatchAndProcessIt(params.strategyVaultAddress);
        break;
      }
      case 'INSTANT_WITHDRAWAL': {
        console.log('>>>> New Instant withdrawal event is stored');

        const userRequest = await this.prisma.l2DepositWithdrawEventsLedger.findFirst({
          where: {
            chainId: params.chain_id,
            assets: params.assets.toWeiString(),
            strategyVaultAddress: params.strategyVaultAddress.address,
            receiverAddress: params.receiverAddress.address,
            spendType: SPEND_TYPE.WITHDRAWAL,
            fundStatus: FUNDS_STATUS.L1VAULT,
          },
          select: {
            blockNumber: true,
            txIndex: true,
            eventIndex: true,
          },
        });
        if (userRequest) {
          await this.prisma.l2DepositWithdrawEventsLedger.update({
            where: {
              blockNumber_txIndex_eventIndex: {
                blockNumber: userRequest.blockNumber,
                txIndex: userRequest.txIndex,
                eventIndex: userRequest.eventIndex,
              },
            },
            data: {
              fundStatus: FUNDS_STATUS.WITHDRAWAL_COMPLETED,
            },
          });
        }
        break;
      }
      default:
        console.log(`❌ Unknown event type: ${eventType.name}`);
        return;
    }
  }

  private async checkIfEventExists(blockNumber: number, txIndex: number, eventIndex: number, strategyVaultAddress: Address, spendType: SPEND_TYPE) {
    return await this.prisma.l2DepositWithdrawEventsLedger.findFirst({
      where: {
        blockNumber,
        txIndex,
        eventIndex,
        strategyVaultAddress: strategyVaultAddress.address,
        spendType,
      },
      select: { txHash: true },
    });
  }
}
