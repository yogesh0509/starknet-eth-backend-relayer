# Offchain

![Offchain Logo](assets/flowchart.png)

## Project Setup

### Docker Setup
```sh
$ sudo docker pull postgres
$ sudo docker run --name restake-offchain-db -e POSTGRES_PASSWORD=admin -d -p 5432:5432 postgres
$ yarn prisma generate
$ yarn prisma db push
$ yarn prisma migrate reset # To reset the database
$ sudo docker stop restake-offchain-db # To stop docker container
$ sudo docker rm restake-offchain-db # To remove docker container
```

### Environment Configuration
Depending upon the value of `NETWORK` and `NODE_ENV`, we pass when running the project, it will pick that env, it will pick the corresponding environment file.

```sh
# In .env

DATABASE_URL="postgresql://postgres:admin@localhost:5432/restake-offchain-db?schema=public"
```

```sh
# In `.env.${NETWORK}.NODE_ENV`

APIBARA_STREAM_CLIENT_URL=
APIBARA_TOKEN=
P_KEY_STARKNET=
P_KEY_ETH=
NODE_URL_ETH=
L2_CURSOR_FOR_DEPOSIT_WITHDRAW_EVENTS=83272 # will be used only if there is no deposit withdrawal events
L2_CURSOR_FOR_L1_TO_L2_MESSAGE=82749 # can set it equal to the block when our contract get deployed
DISCORD_BOT_TOKEN=
DISCORD_CHANNEL_NAME=
DATABASE_URL=
```
### Possible NETWORK Values
1. SEPOLIA
2. MAINNET

### Dependenies
The project has a dependency on v1-sdk-itachi (in-house). Link the v1-sdk-itachi using yarn:

1. Clone and build the v1-sdk-itachi repository:
```sh
git clone https://github.com/0xHashstack/v1-sdk-itachi
cd v1-sdk-itachi
yarn build
yarn link
```
2. Link the dependency in the Offchain project:
```sh
yarn link "@hashstackdev/itachi-sdk"
```

### To run the project

```sh
yarn install
yarn run generate-prisma-types
yarn run start
```

## Database

### Prisma Extensions for CRUD Operations
Automatic conversion between `bigint` and `MyBigNumber` for all models is supported for the following operations:

| Extensions          | Status |
|---------------------|--------|
| createLedger        | ✅     |
| createLedgerMany    | ✅     |
| updateLedger        | ✅     |
| updateLedgerMany    | ✅     |
| findLedgerFirst     | ✅     |
| findLedger          | ✅     |
| findLedgerUnique    | ✅     |

Refer to prisma/extensions.ts for its implementation