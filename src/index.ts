import * as dotenv from 'dotenv';
dotenv.config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

import { L1EventProcessor, L2BridgeIndexer, L2VaultFactoryIndexer } from './Events/index';
import Discord from './monitor/Discord';
import ProtocolMonitoring from './Helper/ProtocolMonitoring';
import { AAVE } from './strategy';

const discordInstance = new Discord();

export function getDiscordInstance(): Discord {
  if (!discordInstance) {
    throw new Error('Discord instance not initialized');
  }
  return discordInstance;
}

export async function startServer() {
  const aave = await AAVE.getInstance();
  const l2VaultFactoryIndexer = new L2VaultFactoryIndexer(aave);
  const l2BridgeIndexer = new L2BridgeIndexer(aave);
  const l1EventProcessor = new L1EventProcessor(aave);
  const protocolMonitoring = new ProtocolMonitoring(l1EventProcessor, l2VaultFactoryIndexer.L2EventProcessor);

  await discordInstance.init();
  await discordInstance.waitTillInitiated();

  l2VaultFactoryIndexer.monitorL2Events();
  l2BridgeIndexer.monitorL2Events();
  l1EventProcessor.monitorL1Events();
  protocolMonitoring.startMonitor();

  console.log('Application Main module Called!! 🚀');
}

export async function stopServer() {
  console.log('Shutting down monitors... 👋');
}

if (require.main === module) {
  startServer();
}
