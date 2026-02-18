require('dotenv').config({ path: `.env.${process.env.NETWORK}.${process.env.NODE_ENV}` });

export const CONFIG = {
  SEPOLIA: {
    CHAIN_ID: '0xaa36a7',
    STARKGATE_CORE_ADDRESS: '0xE2Bb56ee936fd6433DC0F6e7e3b8365C906AA057',
    // Don't change order of stargate array object,
    // We have some logic with array element index
    STARKGATE: [
      {
        name: 'Ether',
        symbol: 'WETH',
        decimals: 18,
        l1_token_address: '0x0000000000000000000000000000000000455448',
        l2_token_address: '0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7',
        l1_bridge_address: '0x8453FC6Cd1bCfE8D4dFC069C400B433054d47bDc',
        l2_bridge_address: '0x04c5772d1914fe6ce891b64eb35bf3522aeae1315647314aac58b01137607f3f',
      },
      {
        name: 'Starknet Token',
        symbol: 'STRK',
        decimals: 18,
        l1_token_address: '0xCa14007Eff0dB1f8135f4C25B34De49AB0d42766',
        l2_token_address: '0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d',
        l1_bridge_address: '0xcE5485Cfb26914C5dcE00B9BAF0580364daFC7a4',
        l2_bridge_address: '0x0594c1582459ea03f77deaf9eb7e3917d6994a03c13405ba42867f83d85f085d',
      },
      {
        name: 'USDC',
        symbol: 'USDC',
        decimals: 6,
        l1_token_address: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
        l1_bridge_address: '0x86dC0B32a5045FFa48D9a60B7e7Ca32F11faCd7B',
        l2_bridge_address: '0x0028729b12ce1140cbc1e7cbc7245455d3c15fa0c7f5d2e9fc8e0441567f6b50',
        l2_token_address: '0x53b40a647cedfca6ca84f542a0fe36736031905a9639a7f19a3c1e66bfd5080',
      },
      {
        name: 'USDT',
        symbol: 'USDT',
        decimals: 6,
        l1_token_address: '0xaA8E23Fb1079EA71e0a56F48a2aA51851D8433D0',
        l1_bridge_address: '0xeDAAA43e4ff599077b73893573C8AB2f843df4E6',
        l2_bridge_address: '0x3913d184e537671dfeca3f67015bb845f2d12a26e5ec56bdc495913b20acb08',
        l2_token_address: '0x02ab8758891e84b968ff11361789070c6b1af2df618d6d2f4a78b0757573c6eb',
      },
    ],
    VAULT_FACTORY_ADDRESS: '0xb884ac2421db0f0da015b79ae9f05da01c11a2b8db9e5eea3179887307d6a8',
    L2_STRATEGY_VAULT: [
      {
        AAVE: [
          {
            token: 'USDT',
            vaultAddress: '0x524bdd75ed6515df7dd76c749dbd1abd76d6cb1e0b5921318f1c5d114ee30e7',
            vaultToken: '0x4830a53283364c6467ddc3de5bd5777b6f4d4f02606ca9404172222b4e0e76e',
            THRESHOLD_DEPOSIT_AMOUNT: 1,
            THRESHOLD_WITHDRAW_AMOUNT: 1,
          },
        ],
        COMPOUND: [
          {
            token: 'USDC',
            vaultAddress: '0x2851ec4f1abaa5900011cd777f433f546b04c1890ab92001b437dcf1ff2a54e',
            vaultToken: '0x6994f819599c0194f64f6ff6bf2ae90e9e3f3a48ddfb0d01c46ba907a6e33df',
            THRESHOLD_DEPOSIT_AMOUNT: 0.5,
            THRESHOLD_WITHDRAW_AMOUNT: 0.5,
          },
          // {
          //   token: 'WETH',
          //   vaultAddress: '0x21a4a479ddcffc515f47579346279f169ed4208fcbdc7033328a7770e9036f2',
          //   vaultToken: '0x1c4066e35ddb21bab056ff8c9d8235280c7c40bb447348f3a8633c287e81574',
          //   THRESHOLD_DEPOSIT_AMOUNT: 0.0001,
          //   THRESHOLD_WITHDRAW_AMOUNT: 0.0001,
          // },
        ],
      },
    ],
    L2_EVENT_HEX: {
      DEPOSIT: '0x9149d2123147c5f43d258257fef0b7b969db78269369ebcf5ebb9eef8592f2',
      REQUEST_WITHDRAWAL: '0x1671cc000a5e41c3d83c73ba55b61ce318cc7093fb0e7962cc82cb0ddda5c31',
      INSTANT_WITHDRAWAL: '0x202c2234b891a37a79f5d734b6fd818e4fbdcef3c2bb8bba6dc11aab1dc4efb',
      STARKGATE_L1_TO_L2_BRIDGE_TRANSFER: '0x4e27c50589ccad9e9fc4b954a8375612ac51bbefa594da7109c7b7d369cb46',
    },
    L1_EOA_WALLET_ADDRESS: '0x242d286D23F457Bd580d609439d2c4b6d36Fa034',
    L2_RELAYER_ADDRESS: '0x069380ac3a70c38102c8c2183a47f7741b93d61cb9dba8de595408759308b14c',
  },
};

export default CONFIG;
