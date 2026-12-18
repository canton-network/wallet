# Traffic Paymaster — Example dApp

A minimal, throwaway UI that proves out `wallet-sdk`'s traffic-purchase API end to end: it shows a
paymaster's conversion rate, shows a traffic account's balance (`getTraffic`), and buys traffic
(`purchaseTraffic`) signed by a real connected wallet — not a raw keypair.

A few small backend scripts (not part of the UI) cover the paymaster side — setting the paymaster up,
serving its off-ledger API, crediting purchases, and funding a party with Amulet — all things a real
wallet provider's own services would do in production.

## Prerequisites

From the repo root:

```bash
pnpm install
pnpm run start:localnet          # LocalNet, with traffic-enforcement enabled
pnpm run generate:traffic-purchase
pnpm run build:all               # the scripts below import the SDK's built dist
pnpm run start:all               # wallet-gateway + a wallet to connect with
```

`build:all` is not optional, and it is worth re-running after a `git pull` or a branch switch: the
workspace packages resolve to their gitignored `dist/`, so a stale one left over from an earlier
checkout surfaces as a confusing `does not provide an export named ...` SyntaxError rather than as a
missing build.

Onboard a party in the wallet you'll connect with. It needs some Amulet (Canton Coin) to spend on
traffic. On LocalNet, use the UI's **Tap 10 Amulet** button and approve the transaction in the
connected wallet; this works for externally signed parties as well. Without any Amulet, a purchase
fails with `Sender has no holdings, so transfer can't be executed.`

## Running

`cd examples/traffic-paymaster` first — these are that package's own scripts, not root ones, so
`pnpm --filter @canton-network/example-traffic-paymaster <script>` works too if you'd rather stay
at the repo root.

One setup step, then three terminals left running:

```bash
cd examples/traffic-paymaster
pnpm initialize        # one-shot: allocates the paymaster, prices traffic, pre-approves it, then exits
```

```bash
pnpm serve-paymaster   # terminal 1, leave running — serves the paymaster's off-ledger API the UI needs
pnpm scan-topup        # terminal 2, leave running — watches the ledger and credits purchases as they happen
pnpm dev               # terminal 3 — http://localhost:8081
```

> **Note:** `scan-topup` won't be needed on Canton 3.7, which ships a built-in traffic-purchase service that credits purchases for you.

`initialize` writes `.env.local` with the paymaster's party id; `serve-paymaster` adds its URL to
the same file, which `dev` then picks up. Run them in this order the first time; after that,
`initialize` doesn't need to be re-run unless you want a fresh paymaster.

In the UI: connect your wallet, check the paymaster's rate and your traffic balance, then buy some
traffic. If your party has no Amulet yet, use **Tap 10 Amulet** first; the UI shows the party's
Amulet balance so you can confirm it landed.
The traffic balance only updates once `scan-topup` notices the purchase on the ledger and credits
it — that's the real shape of the production flow, not a UI bug.

`scan-topup` only credits `TrafficCreditReporter_PublishCredit` exercises the paymaster itself
authorized; an exercise the paymaster only observed is ignored. An exercise with a malformed
argument is logged and skipped, so it cannot block later purchases. It saves its progress to
`.scan-topup-offset.local` and resumes from there, so purchases made while it was stopped are
credited when it restarts. Delete that file to start again from the current ledger end.

`serve-paymaster` and `scan-topup` are thin wrappers around the reference `TrafficPaymasterApi`
and `TrafficScan` from `@canton-network/core-traffic-purchase/paymaster`.

To fund a participant-hosted internal party with Amulet, you can instead use the one-shot tap
script. It cannot submit for externally signed parties; use the UI's wallet-signed tap for those:

```bash
pnpm tap-amulet <partyId> [amount]   # defaults to 10 Amulet if amount is omitted
```

If you'd rather credit a traffic account directly, without a real purchase (e.g. while testing the
UI's balance display), use the one-shot manual script instead:

```bash
pnpm topup <accountId> [trafficAmount]   # defaults to one Amulet's worth of traffic
```

(From the repo root instead: `pnpm --filter @canton-network/example-traffic-paymaster <script> <args>`.)

Writing `pnpm tap-amulet -- <partyId> [amount]` (or `pnpm topup -- …`) works too. pnpm forwards the
`--` to the script rather than eating it, so the script drops a leading one itself.

Run `pnpm test` for the example's unit tests; they do not require LocalNet.

# Technical Notes

It uses the SDK's `TrafficPurchasePlugin` (`sdk.trafficPurchase`) and its traffic namespace
(`sdk.traffic`):

- `sdk.trafficPurchase.setup` — converges the paymaster's on-ledger `TrafficPurchaser` /
  `ConversionRate` contracts (prices traffic).
- `sdk.trafficPurchase.getPaymasterTerms` — reads the paymaster's contracts and their disclosures
  from its off-ledger API.
- `sdk.trafficPurchase.purchaseTraffic` — builds the buyer-signed purchase that pays with
  token-standard holdings and credits traffic on-ledger.
- `sdk.traffic.getTraffic` — reads a traffic account's current balance.
- `sdk.traffic.topUpTraffic` — applies an off-ledger balance delta (admin-only; used by
  `scan-topup` / `topup`).

The credit itself is published through the `TrafficCreditReporter` interface of Canton's
`canton-api-traffic-credit-v1` DAR (`TrafficCreditReporter_PublishCredit`), the contract between Canton's TEA and the
selling application.

We propose a ready-made Daml model,
[`traffic-purchase-models`](../../damljs/traffic-purchase-models/daml/Tea/TrafficPurchase.daml)
(`TrafficPurchaser` + `ConversionRate`), and this example uses it. Wallets are free to implement
their own model instead — as long as it exposes the `TrafficCreditReporter` interface,
`purchaseTraffic` works against it unchanged.
