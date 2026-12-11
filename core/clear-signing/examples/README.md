# Examples

What is in this directory is for reading and running: descriptors to copy from, and scripts that
show clear signing end to end. Test-only data is not here. It lives with the code it tests, in
[src/describers/canton-prepared-transaction](../src/describers/canton-prepared-transaction).

Run a script from the wallet repository:

```sh
pnpm exec tsx core/clear-signing/examples/ping.ts
```

## Scripts

Each script describes one fixed transaction with the reference descriptors, prints the sentences,
and exits with an error when the wording changes. [examples.node.test.ts](../src/describers/canton-prepared-transaction/examples.node.test.ts)
runs them, so the examples cannot drift from the code.

| Script                                     | What it describes                                                                                                                                                                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ping.ts](ping.ts)                         | one `Ping` create, with [ping.json](descriptors/canton-internal/ping.json)                                                                                                                                              |
| [allocation.ts](allocation.ts)             | one two-leg `AllocationFactory_Allocate`, with the `ExternalPartyAmuletRules` descriptor                                                                                                                                |
| [showcase.ts](showcase.ts)                 | three roots of token standard V2 in one transaction: a transfer, an allocation and the withdrawal of an allocation                                                                                                      |
| [sign-descriptors.ts](sign-descriptors.ts) | not an example of clear signing: it signs every descriptor below with a new key, trusts that key and drops the private half. Run it after changing a descriptor: it signs all of them again, so every signature changes |

## Descriptors

Every descriptor is signed by the `examples` key, which the shipped trusted keys trust. Nothing holds its private half, so a changed descriptor needs `sign-descriptors.ts` to run again. Each one
binds to the template named in its `context`. [examples-descriptors.test.ts](../src/describers/canton-prepared-transaction/__tests__/examples-descriptors.test.ts)
checks the signatures, and the schema and parser tests run all of them.

- [descriptors/canton-internal](descriptors/canton-internal): the templates Canton ships itself,
  `Canton.Internal.Ping` and `Canton.Internal.Bong`.
- [descriptors/splice](descriptors/splice): the Splice templates, Amulet (CIP-56 and V2), Utility,
  governance locks, DSO governance and a few others. The captured transactions they are tested
  against are test fixtures, not examples.

## Transactions

[transactions](transactions) holds the prepared transactions the scripts describe. The two-leg
allocation is also used by the Splice tests.

- [ping.ts](transactions/ping.ts): a Ping create prepared by a participant.
- [allocation-multileg.json](transactions/allocation-multileg.json): a captured allocation with its
  hash and hashing scheme.
- [showcase.json](transactions/showcase.json): three V2 roots combined from LocalNet captures.

Descriptors that must be rejected are not examples. They are test fixtures.
