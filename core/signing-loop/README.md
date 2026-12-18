# @canton-network/core-signing-loop

Signing driver for integrating the Canton Wallet Gateway with the Loop wallet. The user approves each signature in Loop, so signing is asynchronous: requests start as `pending` and the gateway polls `getTransaction` until Loop returns `signed`, `rejected` or `failed`.

## Usage

```typescript
import LoopSigningDriver from '@canton-network/core-signing-loop'

const driver = new LoopSigningDriver({
    baseUrl: 'https://api.loop.example',
    apiKey: 'your-api-key',
    timeoutMs: 10000,
})
```

Every call is made for the gateway user, identified by the `sub` and `iss` claims, which Loop has linked to a Loop account.

| Driver method     | Loop API call                                                  |
| :---------------- | :------------------------------------------------------------- |
| `status`          | `GET /api/v1/gateway-signer/link?subject=&issuer=`             |
| `connect`         | `POST /api/v1/gateway-signer/keys` with the code as the name   |
| `createKey`       | `POST /api/v1/gateway-signer/keys`                             |
| `getKeys`         | `GET /api/v1/gateway-signer/keys?subject=&issuer=`             |
| `signTransaction` | `POST /api/v1/gateway-signer/requests`                         |
| `getTransaction`  | `GET /api/v1/gateway-signer/requests/{tx_id}?subject=&issuer=` |

`signTransaction` takes the public key raw or as SPKI and sends Loop the raw 32 bytes. Keys from Loop are raw.

`signMessage`, `getTransactions`, `getConfiguration` and `setConfiguration` return `not_allowed`. Errors from Loop are passed through as `{error, error_description}`. Other failed responses, redirects included, become `http_<status>`, and network errors and timeouts become `unavailable`.

## Linking accounts

Loop only creates keys for a gateway user who is linked to a Loop account. Users link once, by signing in to the gateway's identity provider from Loop or, on devnet and localnet, with a code. A partner API key works with one of the two, for one participant and synchronizer. For linking by sign-in it's also for one identity provider.

A user who isn't linked yet gets a Connect Loop step when they pick Loop as the signing provider of a new wallet. It shows the address of the Linked apps page in Loop and, if Loop gives them a code, a field for it. A user who has used all the keys they approved gets the same step without the field, and approves more keys on that page.

### What Loop needs from you

- The network, participant ID and synchronizer ID the gateway creates parties on.
- For linking by sign-in, the `issuer` of the identity provider, exactly as in the gateway config, and the ID of a public client for Loop. The client uses the authorization code flow with PKCE (S256) and the `openid` scope. Its redirect URI is `/gateway/oidc/callback` on the Loop wallet, so `https://wallet.devnet.looptech.io/gateway/oidc/callback` on devnet. Loop answers with `issuer_mismatch` if it has a different `issuer`.

Loop has to reach the identity provider over https, find its discovery document at `<issuer>/.well-known/openid-configuration` without a redirect, and get the same `sub` from it as the gateway does. You get the API URL and the partner API key from Loop.

### Linking by sign-in

1. On the Linked apps page in Loop, the user picks the gateway and signs in with the account they use in the gateway.
2. They approve the link with their password or passkey.
3. In the gateway, they choose Check again and create the wallet.

### Linking with a code

1. On the Linked apps page in Loop, the user picks the gateway, approves the link and gets a code like `LOOP-AB2C-DE34`, valid for 10 minutes.
2. In the gateway, they enter the code and choose Connect. The gateway shows the Loop account it's now linked to.
3. They create the wallet.

### Errors the user can fix

| Error                           | What the user does                                                               |
| :------------------------------ | :------------------------------------------------------------------------------- |
| `invalid_code`                  | Checks the code or gets a new one in Loop.                                       |
| `rate_limited`                  | Waits 10 minutes after too many wrong codes.                                     |
| `link_required`, `link_revoked` | Links the account as described above, then creates the wallet again.             |
| `invalid_request`               | Picks a party hint of letters, digits, spaces, `-`, `_` and `:`.                 |
| `key_approval_required`         | Approves more keys in Loop. Each approval covers three, and each party uses one. |

## Configuration

The driver accepts a `LoopConfig` object:

| Property    | Type     | Description                                       |
| :---------- | :------- | :------------------------------------------------ |
| `baseUrl`   | `string` | Loop API URL.                                     |
| `apiKey`    | `string` | Partner API key, sent as `Authorization: Bearer`. |
| `timeoutMs` | `number` | Optional request timeout, 10000 ms when not set.  |

### Wallet Gateway Configuration

When running the Wallet Gateway (Remote), configure non-secret settings in the
Gateway config. Listing `loop` under `signingProviders` opts the provider in:

- `signingProviders.loop.baseUrl`: The Loop API URL. Required.
- `signingProviders.loop.apiKeyEnv`: Name of the environment variable that holds the API key. Defaults to `LOOP_API_KEY`.

The API key value stays in that environment variable and is never stored in the config file.

If `signingProviders` is omitted, `LOOP_API_KEY` and `LOOP_API_URL` are read from the
environment. Non-secret variables are ignored once `signingProviders` is present.

Example usage:

```json
{
    "signingProviders": {
        "loop": {
            "baseUrl": "https://api.loop.example",
            "apiKeyEnv": "LOOP_API_KEY"
        }
    }
}
```
