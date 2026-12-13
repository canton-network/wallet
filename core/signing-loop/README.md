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

Every call is made for the gateway user (the `sub` claim), which Loop has linked to a Loop account.

| Driver method     | Loop API call                                          |
| :---------------- | :----------------------------------------------------- |
| `createKey`       | `POST /api/v1/gateway-signer/keys`                     |
| `getKeys`         | `GET /api/v1/gateway-signer/keys?subject=`             |
| `signTransaction` | `POST /api/v1/gateway-signer/requests`                 |
| `getTransaction`  | `GET /api/v1/gateway-signer/requests/{tx_id}?subject=` |

`signMessage`, `getTransactions`, `getConfiguration` and `setConfiguration` return `not_allowed`. Errors from Loop are passed through as `{error, error_description}`. Other failed responses, redirects included, become `http_<status>`, and network errors and timeouts become `unavailable`.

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
