/***
 * L2 Events Indexer
 * Factory class to listen to L2 events using apibara
 */
require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });
import { StreamClient } from '@apibara/protocol';
import { v1alpha2 } from '@apibara/starknet';
import { L2EventProcessor } from '../L2EventProcessor';
import { L2_EVENT_TYPE } from '../../relayer.enum';
import { prisma } from '../../extensions';
import { getDiscordInstance } from '../../index';
import Discord from '../../monitor/Discord';
import CONFIG from '../../constants';
import { AAVE } from '../../strategy';

/**
 * @class L2Indexer
 * Abstract class for listening to L2 events
 */
export abstract class L2Indexer {
  protected apiBaraclient!: StreamClient;
  protected readonly prisma;
  protected readonly L2_EVENT: L2_EVENT_TYPE;
  readonly L2EventProcessor: L2EventProcessor;
  readonly discord: Discord;

  constructor(l2_event: L2_EVENT_TYPE, aave: AAVE) {
    this.L2_EVENT = l2_event;
    this.prisma = prisma;
    this.discord = getDiscordInstance();
    this.L2EventProcessor = new L2EventProcessor(aave);

    const apiBaraStreamUrl = process.env.APIBARA_STREAM_CLIENT_URL;
    const apiBaraToken = process.env.APIBARA_TOKEN;

    if (!apiBaraStreamUrl || !apiBaraToken) {
      throw new Error('apiBara credentials not found!!');
    }

    this.apiBaraclient = this.initializeStreamClient(apiBaraStreamUrl, apiBaraToken);
    console.log('>>>> [EventService] : Event Monitoring Service Ethereum(L2) init 🟢');
  }

  /**
   * Initialize the StreamClient with retry logic
   */
  private initializeStreamClient(apiBaraStreamUrl: string, apiBaraToken: string): StreamClient {
    return new StreamClient({
      url: apiBaraStreamUrl,
      token: apiBaraToken,
      async onReconnect(err, retryCount) {
        console.log('🚧 reconnect', err, retryCount);
        await new Promise(resolve => setTimeout(resolve, 1000));
        return { reconnect: true };
      },
    });
  }

  /**
   * Abstract method for child classes to provide specific configurations
   */
  protected abstract configureApibara(): Promise<void>;

  /**
   * Abstract method for child classes to handle specific events
   */
  protected abstract handleEvent(header: v1alpha2.IBlockHeader, event: v1alpha2.IEvent, receipt: v1alpha2.ITransactionReceipt): void;

  /**
   * Monitor L2 Events based on the event type
   */
  public async monitorL2Events(): Promise<void> {
    await this.configureApibara();
    try {
      for await (const packet of this.apiBaraclient) {
        const { message } = packet;

        switch (message) {
          case 'data':
            await this.handleDataPacket(packet);
            break;
          case 'invalidate':
          case 'heartbeat':
            break;
          default:
            break;
        }
      }
    } catch (error) {
      console.error('💀 Apibara L2 Indexer Initialization failed', error);
      this.discord.fatalError(this.monitorL2Events.name, error);

      setTimeout(() => {
        console.log('🚧 Retrying to initialize Apibara L2 Indexer after 5 seconds...');
        this.monitorL2Events().catch(err => {
          console.error('💀 Failed to restart monitorL2Events', err);
          process.exit(1);
        });
      }, 5000);
    }
  }

  /**
   * Handle incoming data packets and delegate event handling to child classes
   */
  private async handleDataPacket(packet: any): Promise<void> {
    if (!packet.data || !packet.data?.data) return;

    for (const data of packet.data.data) {
      const block = v1alpha2.Block.decode(data);
      const { header, events } = block;

      if (!header || events.length === 0) continue;

      for (const myEvent of events) {
        if (myEvent.event && myEvent.receipt) {
          this.handleEvent(header, myEvent.event, myEvent.receipt);
        }
      }
    }
  }

  public getNetworkConfig() {
    return CONFIG[process.env.NETWORK as keyof typeof CONFIG];
  }
}
