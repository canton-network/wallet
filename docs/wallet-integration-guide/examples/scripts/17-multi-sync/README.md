# Example 17: Multi-Synchronizer DvP Trade

This example implements a Delivery vs Payment (DvP) flow across two synchronizers: Amulet on the global synchronizer and a Token instrument on a dedicated app-synchronizer, settled via the OTC Trading App using only single-party submissions.

## Running Locally

All commands are run from the **repository root** unless noted otherwise.

```bash
# Step 0: Install dependencies
pnpm install

# Step 1: Fetch localnet bundle (first time or after a Splice version update)
pnpm script:fetch:localnet

# Step 2: Generate code and build all components
pnpm generate:all

pnpm build:all

# Step 3: Start localnet (multi-sync is the default; pass --no-multi-sync for single-synchronizer debug mode)
pnpm start:localnet

# Step 4: Run the example
pnpm --filter docs-wallet-integration-guide-examples run run-17

# Step 5: Stop when done (from the repository root)
pnpm stop:localnet
```

## Example details

The goal here is to show an exchange operation with a custom token (`TestToken`) that supports running workflows on both a dedicated synchronizer and the global synchronizer.
A dedicated synchronizer helps avoid some of the traffic costs of using the global synchronizer, but still enables parties to do transactions on the global network,
provided that at some point the contracts are re-assigned (automatically or explicitly) to the global synchronizer.

The parties in the example are:

- **Alice** - hosted on the **app-user** participant. Holds Amulet, buys `TestToken`.
- **Bob** - hosted on the **app-provider** participant. Holds `TestToken`, buys Amulet.
- **Charlie** - hosted on the **app-user** participant. Receives `TestToken` from Alice after settlement.
- **TokenAdmin** - issuer / admin of `TestToken`, also hosted on the **app-provider** participant.
- **TradingApp** - the OTC settlement venue (DvP), hosted on the **app-user** participant (which is connected to both synchronizers).

The trade is a two-legged Delivery-vs-Payment:

- **leg-0:** Alice pays **100 Amulet** to Bob - Amulet lives on the **global** synchronizer.
- **leg-1:** Bob delivers **20 `TestToken`** to Alice - `TestToken` lives on the **app** synchronizer.

Bob's `TestToken` allocation for leg-1 is created **on the app-synchronizer** (where his
holding lives, so no reassignment is needed to allocate). Before settlement, Bob **reassigns**
the allocation from the app-synchronizer to the **global** synchronizer, where `TradingApp`
settles both legs atomically.

After settlement, Alice moves the received `TestToken` holding from the global synchronizer back to the app-synchronizer and transfers it to **Charlie** there. This final step shows that a settled holding can be re-used across synchronizers and still be settled with registry-based single-party transfers.

The whole flow uses **single-party submissions only** (no multi-party signing) and is settled atomically by the TradingApp.

## Topology & DAR vetting

Vetting is per **(participant, synchronizer)**. `app-user` and `app-provider` connect to both
synchronizers and vet the same two DARs on each; `sv` connects to the **global** synchronizer only.
`TradingApp` is hosted on the **app-user** participant, so the settlement venue is itself
connected to both synchronizers.

```text
GLOBAL synchronizer  —  Amulet*  ·  leg-0:  Alice --100 CC-->  Bob
══════════╤═══════════════════════╤═══════════════════════╤═════════════════
          │                       │                       │
          │ vetted on GLOBAL:  TestTokenV1, trading-app  (+ Amulet* preinstalled)
          │                       │                       │
   ┌──────┴───────┐        ┌──────┴───────┐        ┌──────┴───────┐
   │ app-user     │        │ app-provider │        │ sv           │
   │ participant  │        │ participant  │        │ participant  │
   │ Alice        │        │ Bob          │        │ (no example  │
   │ Charlie      │        │ TokenAdmin   │        │  parties)    │
   │ TradingApp   │        │              │        │              │
   └──────┬───────┘        └──────┬───────┘        └──────────────┘
          │                       │
          │ vetted on DEDICATED:  TestTokenV1, trading-app — app-user & app-provider only (sv not connected)
          │                       │
══════════╧═══════════════════════╧═════════════════════════════════════════
APP synchronizer  —  TestToken  ·  leg-1:  Bob --20 TT-->  Alice
```

Vetting matrix (which DAR is vetted where):

| Participant (hosts)                       | global synchronizer                  | app synchronizer         |
| ----------------------------------------- | ------------------------------------ | ------------------------ |
| **app-user** (Alice, Charlie, TradingApp) | TestTokenV1, trading-app, (Amulet\*) | TestTokenV1, trading-app |
| **app-provider** (Bob, TokenAdmin)        | TestTokenV1, trading-app, (Amulet\*) | TestTokenV1, trading-app |
| **sv** (no example parties)               | (Amulet\*)                           | — _(not connected)_      |

DARs referenced above:

- **TestTokenV1** = `splice-test-token-v1-1.0.0.dar` (from the localnet bundle)
- **trading-app** = `splice-token-test-trading-app-1.0.0.dar` (from the localnet bundle)
- **Amulet\*** = `splice-amulet` — pre-vetted on the **global** synchronizer by localnet, **not** by this example.

## Notes

- The TestToken registry used here is `@canton-network/example-test-token-v1-registry`.
- SDK helpers in this flow resolve the TestToken registry via metadata (`token.find`) rather than passing registry URLs through setup objects.
- OTCTrade and TestToken command/template references are taken from `@canton-network/core-splice-codegen` rather than hard-coded template ID strings.
