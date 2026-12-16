# Descriptors

The signed descriptors this package ships. Each one binds to one Daml template, named in its `context`, and is checked by the schema, parser and signature tests. The gateway's test configuration loads them as its descriptor folder. They are not examples to run: see [../examples](../examples/README.md) for the scripts that use them.

There are two kinds:

- [canton-internal](canton-internal) holds the templates Canton ships itself, `Canton.Internal.Ping` and `Canton.Internal.Bong`.
- [splice](splice) holds the templates of Splice and the apps on it: Amulet (CIP-56 and V2), Utility, governance locks, DSO governance and a few others. The captured transactions they are tested against are test fixtures.

Every descriptor is signed by the `examples` key in [../src/signature/trusted-keys.json](../src/signature/trusted-keys.json). Nothing holds its private half, so a changed descriptor needs [../scripts/sign-descriptors.ts](../scripts/sign-descriptors.ts) to run again, which signs all of them with a new key. A `create` entry is present when that create can itself be a root, including when the usual network path creates the same contract inside a choice.

The built-in Ping and Bong templates, in [canton-internal](canton-internal):

- [ping.json](canton-internal/ping.json) — `Canton.Internal.Ping:Ping`
- [bong-proposal.json](canton-internal/bong-proposal.json) — `Canton.Internal.Bong:BongProposal`
- [bong.json](canton-internal/bong.json) — `Canton.Internal.Bong:Bong`
- [explode.json](canton-internal/explode.json) — `Canton.Internal.Bong:Explode`
- [merge.json](canton-internal/merge.json) — `Canton.Internal.Bong:Merge`
- [collapse.json](canton-internal/collapse.json) — `Canton.Internal.Bong:Collapse`

[splice](splice) holds the Splice descriptors. [src/describers/canton-prepared-transaction/splice-contracts.test.ts](../src/describers/canton-prepared-transaction/splice-contracts.test.ts) describes every captured prepared transaction in `src/describers/canton-prepared-transaction/__tests__/fixtures/splice` with them.

Amulet:

- [amulet-external-party-amulet-rules.json](splice/amulet-external-party-amulet-rules.json) — `Splice.ExternalPartyAmuletRules:ExternalPartyAmuletRules`. The create of the rules, and the factory choices through `TransferFactory`, `AllocationFactory` and `SettlementFactory`.
- [amulet-rules.json](splice/amulet-rules.json) — `Splice.AmuletRules:AmuletRules`, including the DevNet tap.
- [amulet-allocation.json](splice/amulet-allocation.json) — `Splice.AmuletAllocation:AmuletAllocation`, the V1 allocation.
- [amulet-allocation-v2.json](splice/amulet-allocation-v2.json) — `Splice.AmuletAllocationV2:AmuletAllocationV2`.
- [amulet-transfer-instruction.json](splice/amulet-transfer-instruction.json) — `Splice.AmuletTransferInstruction:AmuletTransferInstruction`.
- [amulet-transfer-preapproval.json](splice/amulet-transfer-preapproval.json) — `Splice.AmuletRules:TransferPreapproval`.
- [amulet-transfer-preapproval-proposal.json](splice/amulet-transfer-preapproval-proposal.json) — `Splice.Wallet.TransferPreapproval:TransferPreapprovalProposal`.
- [amulet-external-party-setup-proposal.json](splice/amulet-external-party-setup-proposal.json) — `Splice.AmuletRules:ExternalPartySetupProposal`.
- [amulet-locked-amulet.json](splice/amulet-locked-amulet.json) — `Splice.Amulet:LockedAmulet`.

Utility:

- [utility-allocation-factory.json](splice/utility-allocation-factory.json) — `Utility.Registry.App.V0.Service.AllocationFactory:AllocationFactory`, and the factory choices exercised on it.
- [utility-allocation-v2.json](splice/utility-allocation-v2.json) — `Utility.Registry.V0.Holding.AllocationV2:AllocationV2`.
- [utility-dvp-leg-allocation.json](splice/utility-dvp-leg-allocation.json) — `Utility.Registry.V0.Holding.Allocation:DvpLegAllocation`.
- [utility-transfer-offer.json](splice/utility-transfer-offer.json) — `Utility.Registry.App.V0.Model.Transfer:TransferOffer`.
- [utility-transfer-preapproval.json](splice/utility-transfer-preapproval.json) — `Utility.Registry.App.V0.Model.TransferPreapproval:TransferPreapproval`.
- [utility-mint-offer.json](splice/utility-mint-offer.json) — `Utility.Registry.App.V0.Model.Mint:MintOffer`.
- [utility-mint-request.json](splice/utility-mint-request.json) — `Utility.Registry.App.V0.Model.Mint:MintRequest`.
- [utility-burn-offer.json](splice/utility-burn-offer.json) — `Utility.Registry.App.V0.Model.Burn:BurnOffer`.
- [utility-burn-request.json](splice/utility-burn-request.json) — `Utility.Registry.App.V0.Model.Burn:BurnRequest`.

Other Splice roots:

- [governance-lock.json](splice/governance-lock.json) — `Splice.GovernanceLock:GovernanceLock`.
- [governance-lock-transfer.json](splice/governance-lock-transfer.json) — `Splice.GovernanceLock.Transfer:GovernanceLockTransfer`, and the transfer-instruction choices on it.
- [governance-lock-substitution.json](splice/governance-lock-substitution.json) — `Splice.GovernanceLock.Substitution:GovernanceLockSubstitution`, and the transfer-instruction choices on it.
- [vote-request.json](splice/vote-request.json) — `Splice.DsoRules:VoteRequest`.
- [dso-rules.json](splice/dso-rules.json) — `Splice.DsoRules:DsoRules`.
- [balance-update.json](splice/balance-update.json) — `Splice.Splitwell:BalanceUpdate`. One create entry covers both a transfer update and a netting update. The `update` variant is shown with `raw`.
- [transfer-offer.json](splice/transfer-offer.json) — `Splice.Wallet.TransferOffer:TransferOffer`.
- [featured-app-right.json](splice/featured-app-right.json) — `Splice.Amulet:FeaturedAppRight`.
- [wallet-user-proxy.json](splice/wallet-user-proxy.json) — `Splice.Util.FeaturedApp.WalletUserProxy:WalletUserProxy`.
- [otc-trade-proposal.json](splice/otc-trade-proposal.json) — `Splice.Testing.Apps.TradingApp:OTCTradeProposal`.
- [batching-utility.json](splice/batching-utility.json) — `Splice.Util.Token.Wallet.BatchingUtilityV2:BatchingUtility`.

Descriptors that must be rejected are test fixtures, not examples: [invalid-descriptors](../src/describers/canton-prepared-transaction/__tests__/fixtures/invalid-descriptors) holds descriptors the schema rejects, and its `beyond-schema` directory holds descriptors the schema accepts and the parser rejects, because the schema checks only the root of a path and cannot relate a placeholder to its field. The parser rejects each of them. The file name is the defect. The tests run every one through the schema and through the parser `clearSign` uses. [examples/README.md](examples/README.md) says what the examples are, and [the describer's README](../src/describers/canton-prepared-transaction/README.md) says what each test covers.
