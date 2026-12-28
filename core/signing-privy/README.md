# @canton-network/core-signing-privy

A Wallet Gateway signing driver for [Privy](https://www.privy.io/) server wallets. It implements the
`SigningDriverInterface` of `@canton-network/core-signing-lib`. Keys are Privy wallets on the `canton` chain: Privy
holds them, and the Wallet Gateway only sees public keys and signatures.

The driver is a thin wrapper over `privySigningDriverMethods`, from the `/privy-node` entry of
[`@fairmint/canton-privy-sdk`](https://www.npmjs.com/package/@fairmint/canton-privy-sdk).

## Installation

This package is part of the Wallet Gateway monorepo and is typically installed as a workspace dependency.

```bash
pnpm add @canton-network/core-signing-privy
```

## Usage

```typescript
import PrivySigningDriver, {
    type PrivyConfig,
} from '@canton-network/core-signing-privy'

const config: PrivyConfig = {
    appId: '<Privy app ID>',
    appSecret: '<Privy app secret>',
    authorizationKey: '<authorization private key, base64 PKCS#8 P-256>',
    participantId: 'participant1::1220...',
    privyPolicyIds: ['<Privy policy ID>'],
}

// `store` is a `SigningDriverStore`. Throws on a malformed participant ID or authorization key.
const driver = new PrivySigningDriver(config, store)
```

The driver uses external parties (`PartyMode.EXTERNAL`): the Wallet Gateway takes the public key from `createKey`,
builds the party's topology transactions, has the driver sign their hash, and allocates the party.

It needs the user's `sub` claim, so each Wallet Gateway user reaches only their own keys. The `sub` may come from any
identity provider, so the driver keys a user's wallets by the SHA-256 of the exact `sub`, never by the `sub` itself:
`alice` and `did:privy:alice` are two users with separate keys.

### Features

- **Key management.**
    - `createKey`: creates a Privy `canton` wallet owned by the authorization key, with the `privyPolicyIds`
      policies. Creating a key with the same name again for the same user returns the same key.
    - `getKeys`: lists the user's keys.
- **Signing.**
    - `signTransaction`: signs a prepared transaction (hashing scheme V2 or V3) or a party's topology transactions. It
      never signs the given hash blind: it recomputes the hash and refuses one that does not match. It signs a
      transaction only for the key's own party, and a topology only for that party hosted on `participantId` alone.
      Keys sign at once, so the result is always `signed`.
    - `signMessage` is not supported and returns a `not_allowed` error.
- **Transaction monitoring.** `getTransaction`, `getTransactions` and `subscribeTransactions` read the user's signed
  transactions from the signing store. `getTransactions` looks at the user's 100 most recent ones.
- **Configuration.** `getConfiguration` returns no secret. `setConfiguration` changes nothing: the configuration is
  fixed when the driver is built.

## Configuration

The driver accepts a `PrivyConfig` object:

| Property           | Type       | Description                                                                         |
| :----------------- | :--------- | :---------------------------------------------------------------------------------- |
| `appId`            | `string`   | Privy app ID.                                                                       |
| `appSecret`        | `string`   | Privy app secret.                                                                   |
| `authorizationKey` | `string`   | Authorization private key, base64 PKCS#8 P-256. It owns every key the driver makes. |
| `participantId`    | `string`   | The participant that hosts the parties.                                             |
| `privyPolicyIds`   | `string[]` | Privy policy IDs that every key gets, and every key it signs with must carry.       |

### Privy setup

1. Create a Privy app and note its app ID and app secret.
2. Create an authorization key (P-256) in the Privy dashboard. Its private key goes in the Wallet Gateway's
   environment, never in the config file.
3. Create a Privy policy for `canton` wallets, owned by the authorization key, and note its ID. Run this once, for
   example as `policy.mts`. The policy allows signing and denies `exportPrivateKey`, and Privy enforces it on every
   signature.

```typescript
import {
    createPrivyCantonPolicy,
    privyNodeAuthorizationKey,
} from '@fairmint/canton-privy-sdk/privy-node'
import { PrivyClient } from '@privy-io/node'

const client = new PrivyClient({
    appId: process.env.PRIVY_APP_ID!,
    appSecret: process.env.PRIVY_APP_SECRET!,
})
const { publicKeyDer } = await privyNodeAuthorizationKey({
    keyRef: 'wallet-gateway',
    privateKey: process.env.PRIVY_AUTHORIZATION_KEY!,
})
const { policyId } = await createPrivyCantonPolicy({
    client,
    name: 'wallet-gateway',
    owner: { publicKeyDer },
})
console.log(policyId)
```

Back up the authorization key: without it, no existing party can sign.

### Wallet Gateway Configuration

When running the Wallet Gateway (Remote), listing `privy` under `signingProviders` opts the
provider in:

- `signingProviders.privy.appId`: Privy app ID. Required.
- `signingProviders.privy.participantId`: The participant that hosts the parties. Required.
- `signingProviders.privy.privyPolicyIds`: Privy policy IDs for the keys. Required.
- `signingProviders.privy.appSecretEnv`: Name of the environment variable that holds the app
  secret. Defaults to `PRIVY_APP_SECRET`.
- `signingProviders.privy.authorizationKeyEnv`: Name of the environment variable that holds the
  authorization private key. Defaults to `PRIVY_AUTHORIZATION_KEY`.
- `signingStore`: The database that keeps the signatures, which the Wallet Gateway reads back to execute. Required.
  It never holds a private key of this provider.

Secret values stay in those environment variables, never in the config file. If a secret or `signingStore` is
missing, or the driver refuses the participant ID or the authorization key, the Wallet Gateway does not register the
provider and reports a warning at startup.

```json
{
    "signingProviders": {
        "privy": {
            "appId": "<Privy app ID>",
            "participantId": "participant1::1220...",
            "privyPolicyIds": ["<Privy policy ID>"],
            "appSecretEnv": "PRIVY_APP_SECRET",
            "authorizationKeyEnv": "PRIVY_AUTHORIZATION_KEY"
        }
    },
    "signingStore": {
        "connection": {
            "type": "sqlite",
            "database": "signingStore.sqlite"
        }
    }
}
```

## Limits

- The Wallet Gateway decides what is signed: the user approves each transaction, except those sent with an API key,
  which are signed without approval. The driver checks the hash, the party and the participant,
  and Privy enforces its policies. Neither judges what a transaction does.
- One driver serves one participant, even if the Wallet Gateway serves several networks. A party on another participant
  cannot be created with it.
- A key keeps the policies and the authorization key it was created with. After either changes in the configuration,
  the driver refuses to sign with existing keys. To replace the authorization key,
  [move the wallets and the policy to the new one](https://github.com/Fairmint/canton-privy-sdk/blob/main/docs/privy-setup.md#rotate-the-secrets)
  in Privy first, while you still hold the old one.
- A key name, which is the party hint of a new wallet, has at most 64 letters, digits, spaces or `_ . : -`.
- A key signs only for the party whose namespace is that key. It cannot sign as a delegated key of another party.
- A transaction with more than 32 root actions, or longer than 1,048,576 base64 characters, is refused.
- Privy lists wallets by owner, and the authorization key owns every user's keys. `getKeys` therefore reads all of them
  and slows as their number grows. Signing looks up the one key by its address.

## License

Apache-2.0
