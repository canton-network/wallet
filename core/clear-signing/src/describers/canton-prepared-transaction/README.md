# Canton prepared transaction describer

The describer for `canton-prepared-transaction` payloads. It is registered in
[../registry.ts](../registry.ts) and exposed as `cantonPreparedTransactionDescriber` in
[index.ts](index.ts). For what it does, see the [package README](../../../README.md).

Tests sit next to the code they test, as `*.test.ts`. Test-only data is in `__tests__`. The
signed descriptors are in [descriptors](../../../descriptors/README.md) and the scripts that use them
are in [examples](../../../examples/README.md). The tests use both from there.

## Source

| File                                                               | Role                                                                         |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| [describe.ts](describe.ts)                                         | describes the roots of a transaction with the descriptors bound to them      |
| [descriptor.ts](descriptor.ts)                                     | the descriptor document and its parser                                       |
| [roots.ts](roots.ts)                                               | decodes a prepared transaction, its root nodes and the contracts they act on |
| [path.ts](path.ts), [format.ts](format.ts), [intent.ts](intent.ts) | paths into Daml values, how a value is shown, and intent sentences           |
| [hash.ts](hash.ts)                                                 | recomputes the hash of the transaction and compares it                       |
| [index.ts](index.ts)                                               | the `Describer` for this kind                                                |

## Tests

| Test                                                                                                                         | What it covers                                                                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [describe.test.ts](describe.test.ts)                                                                                         | `clearSign` on built and fixture transactions: statuses, hash binding, descriptor binding and trust, optional and list fields, the `$schema` check |
| [descriptor.test.ts](descriptor.test.ts)                                                                                     | the parser accepts every example descriptor and rejects every file under `invalid-descriptors`                                                     |
| [schema.node.test.ts](schema.node.test.ts)                                                                                   | the JSON Schema in `api-specs` and the parser agree on the same descriptors. Node only                                                             |
| [format.test.ts](format.test.ts), [path.test.ts](path.test.ts), [roots.test.ts](roots.test.ts), [hash.test.ts](hash.test.ts) | one module each                                                                                                                                    |
| [index.test.ts](index.test.ts)                                                                                               | `checkDescriptor` of the describer                                                                                                                 |
| [splice-contracts.test.ts](splice-contracts.test.ts)                                                                         | Splice templates with awkward shapes, and the exact sentence of every captured Splice transaction                                                  |
| [token-standard.test.ts](token-standard.test.ts)                                                                             | the Amulet and Utility descriptors on every root a token holder submits, V1 and V2                                                                 |
| [examples.node.test.ts](examples.node.test.ts)                                                                               | the example scripts, run as functions. Node only                                                                                                   |
| [\_\_tests\_\_/examples-descriptors.test.ts](__tests__/examples-descriptors.test.ts)                                         | the example descriptors are signed by the `examples` key and describe their transactions                                                           |

Tests named `*.node.test.ts` run in Node only. The others run in Node and in the browser.

## `__tests__`

Test support, not tests.

- [helpers.ts](__tests__/helpers.ts) builds payloads, runs `clearSign` and reads results. It makes the key the tests sign with, which exists for the run only, and a `clearSign` that trusts it.
- [splice.ts](__tests__/splice.ts) loads the Splice fixtures and descriptors for the Splice tests.
- [fixtures/ping.ts](__tests__/fixtures/ping.ts): Ping creates. The builtin one comes from the examples.

### `fixtures`

| Directory or file                    | What it is                                                                                                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `splice/`                            | prepared transactions captured from a local Canton for Splice templates. Each has an `id`, the base64 transaction, its hash and hashing scheme                                                         |
| `token-standard/`                    | captures of the token standard roots (V1 and V2, Amulet and Utility), prepared on the package ids the reference descriptors bind to                                                                    |
| `v2-*.json`                          | prepared transactions of the V2 hashing scheme for each shape of Daml value: all values, create and exercise, interface exercise, nested creates, maps, variants and enums. Each has its expected hash |
| `invalid-descriptors/`               | descriptors the schema rejects. The parser rejects each of them too. The file name is the defect                                                                                                       |
| `invalid-descriptors/beyond-schema/` | descriptors the schema accepts and the parser rejects, because the schema checks only the root of a path and cannot relate a placeholder to its field                                                  |

To add a case for a descriptor that must be rejected, add a file to one of the last two directories.
The tests pick it up.
