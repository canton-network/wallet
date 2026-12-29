# Traffic Purchase

Generated JavaScript/TypeScript bindings for the `Tea.TrafficPurchase` Daml model
(`damljs/traffic-purchase-models`), which sells Canton network traffic for CIP-0056 token-standard
assets.

The bindings are not committed: run `pnpm generate:traffic-purchase` (part of `pnpm generate:all`)
before building this package.

## The paymaster's off-ledger API

`TrafficPurchaseClient` uses the HTTP API that a traffic paymaster serves, so a buyer can discover the
paymaster's half of a purchase instead of being handed it out of band:

|                                                                             |                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------- |
| `GET /registry/traffic-purchase/v1/traffic-purchaser`                       | the `TrafficPurchaser` to exercise, and the receiver |
| `GET /registry/traffic-purchase/v1/conversion-rates/{instrumentId}?admin=…` | the `ConversionRate`, its terms, and its contract id |

Both answers carry the **disclosures** for the contract they name, which is the point: the paymaster
is the sole signatory of both templates, so a buyer is not a stakeholder and cannot produce their
`createdEventBlob`s itself.

The spec lives at `api-specs/traffic-purchase/v1/traffic-purchase-v1.yaml`.

`sdk.trafficPurchase.getPaymasterTerms({ paymasterApiUrl, … })` (the `TrafficPurchasePlugin`) is the
consumer; its result is spread into `purchaseTraffic`.
