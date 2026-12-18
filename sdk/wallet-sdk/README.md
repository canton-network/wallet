# Wallet SDK

This package provides a TypeScript SDK for interacting with the Canton Network, with the aim of making wallet integrations easy. Currently the SDK only supports NodeJS environments.

## Features

- Authenticate & connect to a synchronizer
- Allocate parties with an external keypair
- Read active contracts on the ledger
- Decode and validate prepared transactions
- Sign and submit transactions

## Installation

Install the SDK with your package manager of choice

```shell
$ npm install @canton-network/wallet-sdk
```

or

```shell
$ pnpm add @canton-network/wallet-sdk
```

## Getting Started

Import and configure the SDK:

```ts
import { SDK } from '@canton-network/wallet-sdk'

const auth: TokenProviderConfig = {
    method: 'self_signed',
    issuer: 'unsafe-auth',
    credentials: {
        clientId: 'ledger-api-user',
        clientSecret: 'unsafe',
        audience: 'https://canton.network.global',
        scope: '',
    },
}

const sdk = await SDK.create({
    auth,
    ledgerClientUrl: 'http:ledgerClientHost:port',
})

//alternatively, if you have a Provider with LedgerApi capabilities

const sdk = await SDK.create(provider)
```

## Buying traffic

`TrafficPurchasePlugin` buys traffic from a paymaster and pays with token-standard holdings. It
pays through the token namespace, so register it on an SDK extended with `token`.
`purchaseTraffic` builds the command and does not submit it; the purchaser signs it:

```ts
const sdk = (
    await SDK.create({ ...options, token: tokenConfig })
).registerPlugins([TrafficPurchasePlugin])

const terms = await sdk.trafficPurchase.getPaymasterTerms({
    paymasterApiUrl: 'https://paymaster.example',
    instrumentId: 'Amulet',
    registryUrl,
})

const [command, disclosedContracts] = await sdk.trafficPurchase.purchaseTraffic(
    {
        ...terms,
        purchaser,
        instrumentId: 'Amulet',
        registryUrl,
        targetAccount,
        trafficAmount: '1048576',
    }
)

await sdk.ledger
    .prepare({ partyId: purchaser, commands: command, disclosedContracts })
    .sign(privateKey)
    .execute({ partyId: purchaser })
```

- **Paymaster terms.** A purchase needs the paymaster's `TrafficPurchaser` and `ConversionRate`
  contract ids, its receiver party, the conversion rate, and a disclosure for each contract. The
  paymaster is the only signatory of both contracts, so only the paymaster can produce the
  disclosures. `getPaymasterTerms` reads them from the paymaster's off-ledger API, including
  `expiresAt` and `maxTrafficPerPurchase` to show before buying. They can also be passed directly.
- **Paymaster credentials.** Requests to a paymaster carry no credentials unless the plugin is
  registered as `TrafficPurchasePlugin.configure({ paymasters: [{ apiUrl, auth }] })`. A token is
  sent only when `paymasterApiUrl` is exactly the configured `apiUrl`, after URL normalisation;
  another path or port gets no token.
- **Amount.** With `trafficAmount`, the cost is computed from the conversion rate and holdings are
  selected to cover it. Without it, the holdings named in `inputUtxos` are spent in full.
- **Validation.** The SDK does not repeat the checks of the Daml model. An expired rate, a
  purchase above `maxTrafficPerPurchase`, or holdings the purchaser does not own are rejected by
  `prepare`, before anything is signed.
- **Crediting.** The purchase exercises `TrafficCreditReporter_PublishCredit` for `targetAccount`.
  The paymaster's participant reads that exercise and credits the account. No contract is created
  for the credit.

For more guides, examples and code snippets, see the [docs](https://docs.digitalasset.com/integrate/devnet/index.html).
