import { formatHex } from '../utils';
import { Address } from '@hashstackdev/itachi-sdk';
import { L2Indexer } from '../Events/index';
import { FieldElement, Filter, StarkNetCursor, v1alpha2 } from '@apibara/starknet';
import { L2_EVENT_TYPE } from '../relayer.enum';
import { AAVE } from '../strategy';

export class FundRecoveryManager extends L2Indexer {
  readonly VAULT_FACTORY_ADDRESS: Address;
  protected filters!: Uint8Array;
  constructor(aave: AAVE) {
    super(L2_EVENT_TYPE.VAULT_FACTORY, aave);
    this.VAULT_FACTORY_ADDRESS = new Address(this.getNetworkConfig().VAULT_FACTORY_ADDRESS);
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

    const lastBlock: number = 86465;

    this.apiBaraclient.configure({
      filter: this.filters,
      batchSize: 1,
      cursor: StarkNetCursor.createWithBlockNumber(lastBlock), // It will start looking for lastBlock + 1  block
      finality: 'DATA_STATUS_ACCEPTED',
    });
  }

  public async handleEvent(header: v1alpha2.IBlockHeader, event: v1alpha2.IEvent, receipt: v1alpha2.ITransactionReceipt) {
    if (!event.keys || !event.data || !event.index || !header) return null;

    const eventKey = formatHex(FieldElement.toHex(event.keys[0]));
    console.log(event.data);
    console.log('-----------------');
  }
}

// ? ========================================
// ? dlya testa
// ? ========================================

if (require.main === module) {
  const main = async () => {
    // const serv = new FundRecoveryManager();
    // serv.monitorL2Events();
  };

  main();
}
