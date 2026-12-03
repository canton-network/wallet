# Traffic purchase (TEA)

Buying Canton traffic with CIP-0056 token-standard assets, through the Wallet SDK.

A buyer pays a **paymaster** in a token-standard asset (Amulet, for example). In the same
transaction, the paymaster credits a **TEA account** (Traffic Enforcement App) with a given number
of traffic bytes. The ledger handles payment and records the credit. The participant's TEA reads the
credit from the transaction tree and updates the account balance.

## Architecture

```
┌──────────────┐  purchaseTraffic   ┌───────────────────────┐  TrafficPurchaser_PurchaseCredits
│ Buyer wallet │───────────────────►│ wallet-sdk `traffic`  │─────────────┐
│ (Wallet SDK) │                    │      namespace        │             ▼
└──────────────┘                    └───────┬───────┬───────┘    ┌──────────────────┐
                    token registry API      │       │            │ Canton ledger    │
            (transfer factory + context) ◄──┘       │            │  1. Transfer     │
                                                    │            │  2. PublishCredit│
     paymaster API (optional, non-standard) ◄───────┘            └────────┬─────────┘
     (TrafficPurchaser, ConversionRate + disclosures)                     │ reads exercise
                                                                          ▼
                                                                 ┌──────────────────┐
                                                                 │ TEA (participant)│
                                                                 │ /v2/traffic/*    │
                                                                 └──────────────────┘
```

| Part                                  | Location                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------- |
| `Canton.Api.Traffic.CreditV1` (Daml)  | `damljs/canton-traffic-credit/` (copy from Canton for now)                 |
| Reference model `Tea.TrafficPurchase` | `damljs/traffic-purchase-models/daml/Tea/TrafficPurchase.daml`             |
| TS bindings + paymaster API client    | `core/traffic-purchase` (`@canton-network/core-traffic-purchase`)          |
| Paymaster off-ledger API (OpenAPI)    | `api-specs/traffic-purchase/v1/traffic-purchase-v1.yaml`                   |
| SDK namespace `sdk.traffic`           | `sdk/wallet-sdk/src/wallet/namespace/traffic/`                             |
| End-to-end test (LocalNet)            | `sdk/wallet-sdk/src/wallet/namespace/traffic/purchase.integration.test.ts` |

### The contract: `CreditV1` interface

The TEA only depends on the **`TrafficCreditReporter` interface** and its
`TrafficCreditReporter_PublishCredit` choice (`accountId`, `trafficAmount`, `purchaser`, …). It
reads that exercise from the transaction tree and credits the account. It does not inspect who
called the choice or how the traffic was paid for.

**You can bring your own contracts.** `Tea.TrafficPurchase` is a reference implementation, not a
requirement. Any template that implements `TrafficCreditReporter` can credit traffic. That includes
other payment flows, pricing rules, subscription models and multi-step settlement. Implementations
must:

- Reject invalid account ids and non-positive amounts in `trafficCreditReporter_publishCreditImpl`.
- Exercise `PublishCredit` **only after payment has completed**. Any choice that runs it with the
  paymaster's authority credits traffic.

The SDK's `setup` and `purchaseTraffic` methods build commands for the reference model. A custom
model creates its own commands and submits them through `sdk.ledger.prepare(...)`.

### The reference model: `Tea.TrafficPurchase`

- `TrafficPurchaser`: one per paymaster. It is signed by the paymaster and implements
  `TrafficCreditReporter`. Its `TrafficPurchaser_PurchaseCredits` choice is controlled by the
  buyer. The choice validates the buyer's holdings, prices the purchase, and settles payment with
  the registry's `TransferFactory_Transfer`. It accepts only `Completed` transfers. It then
  exercises `PublishCredit`.
- `ConversionRate`: one per accepted instrument. It specifies traffic bytes per unit and can also
  specify `expiresAt` and `maxTrafficPerPurchase`. `ConversionRate_Update` changes the price by
  creating a new contract id.

Both templates have the paymaster as their only signatory. The buyer is not a stakeholder, so they
must be provided to the buyer as **disclosed contracts**.

### Paymaster API: optional and not standardized

`traffic-purchase-v1.yaml` describes a **proposed, optional** HTTP API. It returns the paymaster's
`TrafficPurchaser`, the `ConversionRate` for each instrument, and their disclosures. Unlike the
token-standard off-ledger API, it is **not part of a CIP or any standardization process**, and it
may change.

Implementers can supply the disclosures in any other way, such as their own backend, a config file,
or an out-of-band channel. `purchaseTraffic` accepts `trafficPurchaserCid`, `conversionRateCid`,
`paymasterReceiver` and `disclosedContracts` directly as an alternative to `paymasterApiUrl`.
Values passed explicitly always take precedence over values from the API.

## Usage

### One-time setup

```bash
pnpm script:fetch:localnet           # splice DARs (token-standard v1 interfaces)
pnpm generate:canton-traffic-credit  # builds the CreditV1 DAR
pnpm generate:traffic-purchase       # builds the model DAR + JS bindings
```

The `/v2/traffic/*` endpoints require `traffic-enforcement.enabled = true` on the participant.
`pnpm start:localnet` turns it on for the app-user participant.

### Enable the namespace

```ts
const sdk = await SDK.create({
    auth,
    ledgerClientUrl,
    traffic: { registries: [registryUrl], auth /* , paymasterAuth */ },
})
```

### Paymaster: converge the setup

`setup` is idempotent. It plans only the creates and repricings that are needed. It does not submit
anything.

```ts
await sdk.ledger.dar.upload(darBytes, packageId) // from core-traffic-purchase

const plan = await sdk.traffic.setup({
    paymaster,
    conversionRates: [
        { instrumentId: { admin, id: 'Amulet' }, conversionRate: '1048576' },
    ],
})
if (plan.commands.length > 0) {
    await sdk.ledger.internal.submit({
        commands: plan.commands,
        actAs: [paymaster],
    })
}
// sdk.traffic.readTrafficSetup(paymaster) shows what is live on the ledger
```

The paymaster also needs a transfer pre-approval for Amulet so that it can receive direct transfers.

### Buyer: purchase traffic

```ts
const [command, disclosedContracts] = await sdk.traffic.purchaseTraffic({
    purchaser: buyer,
    instrumentId: 'Amulet',
    registryUrl, // token registry (transfer factory)
    targetAccount: buyer, // TEA account to credit, may differ from the purchaser
    trafficAmount: '2097152', // omit to spend all offered holdings
    paymasterApiUrl, // or: trafficPurchaserCid, conversionRateCid,
    //     paymasterReceiver, conversionRate, disclosedContracts
})

await sdk.ledger
    .prepare({ partyId: buyer, commands: command, disclosedContracts })
    .sign(privateKey)
    .execute({ partyId: buyer })
```

If the model rejects the purchase, for example because the rate expired, the amount is over the
cap, or the buyer does not own the holdings, `prepare` reports the error before anything is signed.

### Accounts

```ts
await sdk.traffic.getTraffic(accountId) // balance
await sdk.traffic.topUpTraffic({ accountId, balanceDelta }) // admin, off-ledger
```
