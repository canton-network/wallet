# @canton-network/core-clear-signing

Describes a Canton prepared transaction in words, before it is signed. `clearSign` takes a `canton-prepared-transaction` signing payload (the prepared-transaction bytes, the hash the user is asked to approve, and the hashing scheme of that hash) and any number of clear-signing descriptors. It returns one operation per root node, in root order. A descriptor can word a create or an exercise. Every other root is still returned.

This package implements `ClearSigner`, the interface of [@canton-network/core-clear-signing-lib](../clear-signing-lib/README.md). That package defines the types of the request, the result and the errors, and the meta-schema of the descriptor, and its README is the specification of the descriptor. This README describes how this implementation behaves, including the choices the interface leaves to an implementation: which signatures it trusts, and what it checks beyond the schema.

A descriptor is one JSON document bound to one Daml template, by package ID, module and entity. It has a stable sentence, an optional sentence with placeholders, and typed fields. The format is the 0.1.0 Canton Clear Signing Descriptor, modelled on ERC-7730, and is described under [The descriptor document](#the-descriptor-document).

## Layout

- [src/clear-sign.ts](src/clear-sign.ts) is the entry point: `clearSign` finds the describer for a payload's kind and runs it.
- [src/describers](src/describers) holds the `Describer` and `DescriberRegistry` interfaces and one folder per payload kind. [canton-prepared-transaction](src/describers/canton-prepared-transaction/README.md) describes a Canton prepared transaction, and a future kind such as EIP-712 gets a sibling folder.
- [src/json](src/json) is the shared JSON layer: strict reading of descriptor text, and the RFC 8785 canonical form that is signed.
- [src/signature](src/signature) signs and verifies descriptors with Ed25519 and holds the trusted keys they are checked against.
- [src/testing](src/testing) is `@canton-network/core-clear-signing/testing`: a throwaway signing key and a registry that trusts it, for tests.
- [src/bytes.ts](src/bytes.ts) and [src/errors.ts](src/errors.ts) are the canonical base64 helpers and the `ClearSignError` type.
- [examples](examples) has runnable scripts, the signed example descriptors and the script that re-signs them. [examples/README.md](examples/README.md) lists them. Tests sit next to the code they test, with their fixtures in `__tests__`.

## Example descriptors

The descriptors live in [examples/descriptors](examples/descriptors). [examples/README.md](examples/README.md) lists what is in `examples`. Each file binds to the template named here. A `create` entry is present when that create can itself be a root, including when the usual network path creates the same contract inside a choice.

The built-in Ping and Bong templates, in [examples/descriptors/canton-internal](examples/descriptors/canton-internal):

- [ping.json](examples/descriptors/canton-internal/ping.json) — `Canton.Internal.Ping:Ping`
- [bong-proposal.json](examples/descriptors/canton-internal/bong-proposal.json) — `Canton.Internal.Bong:BongProposal`
- [bong.json](examples/descriptors/canton-internal/bong.json) — `Canton.Internal.Bong:Bong`
- [explode.json](examples/descriptors/canton-internal/explode.json) — `Canton.Internal.Bong:Explode`
- [merge.json](examples/descriptors/canton-internal/merge.json) — `Canton.Internal.Bong:Merge`
- [collapse.json](examples/descriptors/canton-internal/collapse.json) — `Canton.Internal.Bong:Collapse`

[examples/descriptors/splice](examples/descriptors/splice) holds the Splice descriptors. [src/describers/canton-prepared-transaction/splice-contracts.test.ts](src/describers/canton-prepared-transaction/splice-contracts.test.ts) describes every captured prepared transaction in `src/describers/canton-prepared-transaction/__tests__/fixtures/splice` with them.

Amulet:

- [amulet-external-party-amulet-rules.json](examples/descriptors/splice/amulet-external-party-amulet-rules.json) — `Splice.ExternalPartyAmuletRules:ExternalPartyAmuletRules`. The create of the rules, and the factory choices through `TransferFactory`, `AllocationFactory` and `SettlementFactory`.
- [amulet-rules.json](examples/descriptors/splice/amulet-rules.json) — `Splice.AmuletRules:AmuletRules`, including the DevNet tap.
- [amulet-allocation.json](examples/descriptors/splice/amulet-allocation.json) — `Splice.AmuletAllocation:AmuletAllocation`, the V1 allocation.
- [amulet-allocation-v2.json](examples/descriptors/splice/amulet-allocation-v2.json) — `Splice.AmuletAllocationV2:AmuletAllocationV2`.
- [amulet-transfer-instruction.json](examples/descriptors/splice/amulet-transfer-instruction.json) — `Splice.AmuletTransferInstruction:AmuletTransferInstruction`.
- [amulet-transfer-preapproval.json](examples/descriptors/splice/amulet-transfer-preapproval.json) — `Splice.AmuletRules:TransferPreapproval`.
- [amulet-transfer-preapproval-proposal.json](examples/descriptors/splice/amulet-transfer-preapproval-proposal.json) — `Splice.Wallet.TransferPreapproval:TransferPreapprovalProposal`.
- [amulet-external-party-setup-proposal.json](examples/descriptors/splice/amulet-external-party-setup-proposal.json) — `Splice.AmuletRules:ExternalPartySetupProposal`.
- [amulet-locked-amulet.json](examples/descriptors/splice/amulet-locked-amulet.json) — `Splice.Amulet:LockedAmulet`.

Utility:

- [utility-allocation-factory.json](examples/descriptors/splice/utility-allocation-factory.json) — `Utility.Registry.App.V0.Service.AllocationFactory:AllocationFactory`, and the factory choices exercised on it.
- [utility-allocation-v2.json](examples/descriptors/splice/utility-allocation-v2.json) — `Utility.Registry.V0.Holding.AllocationV2:AllocationV2`.
- [utility-dvp-leg-allocation.json](examples/descriptors/splice/utility-dvp-leg-allocation.json) — `Utility.Registry.V0.Holding.Allocation:DvpLegAllocation`.
- [utility-transfer-offer.json](examples/descriptors/splice/utility-transfer-offer.json) — `Utility.Registry.App.V0.Model.Transfer:TransferOffer`.
- [utility-transfer-preapproval.json](examples/descriptors/splice/utility-transfer-preapproval.json) — `Utility.Registry.App.V0.Model.TransferPreapproval:TransferPreapproval`.
- [utility-mint-offer.json](examples/descriptors/splice/utility-mint-offer.json) — `Utility.Registry.App.V0.Model.Mint:MintOffer`.
- [utility-mint-request.json](examples/descriptors/splice/utility-mint-request.json) — `Utility.Registry.App.V0.Model.Mint:MintRequest`.
- [utility-burn-offer.json](examples/descriptors/splice/utility-burn-offer.json) — `Utility.Registry.App.V0.Model.Burn:BurnOffer`.
- [utility-burn-request.json](examples/descriptors/splice/utility-burn-request.json) — `Utility.Registry.App.V0.Model.Burn:BurnRequest`.

Other Splice roots:

- [governance-lock.json](examples/descriptors/splice/governance-lock.json) — `Splice.GovernanceLock:GovernanceLock`.
- [governance-lock-transfer.json](examples/descriptors/splice/governance-lock-transfer.json) — `Splice.GovernanceLock.Transfer:GovernanceLockTransfer`, and the transfer-instruction choices on it.
- [governance-lock-substitution.json](examples/descriptors/splice/governance-lock-substitution.json) — `Splice.GovernanceLock.Substitution:GovernanceLockSubstitution`, and the transfer-instruction choices on it.
- [vote-request.json](examples/descriptors/splice/vote-request.json) — `Splice.DsoRules:VoteRequest`.
- [dso-rules.json](examples/descriptors/splice/dso-rules.json) — `Splice.DsoRules:DsoRules`.
- [balance-update.json](examples/descriptors/splice/balance-update.json) — `Splice.Splitwell:BalanceUpdate`. One create entry covers both a transfer update and a netting update. The `update` variant is shown with `raw`.
- [transfer-offer.json](examples/descriptors/splice/transfer-offer.json) — `Splice.Wallet.TransferOffer:TransferOffer`.
- [featured-app-right.json](examples/descriptors/splice/featured-app-right.json) — `Splice.Amulet:FeaturedAppRight`.
- [wallet-user-proxy.json](examples/descriptors/splice/wallet-user-proxy.json) — `Splice.Util.FeaturedApp.WalletUserProxy:WalletUserProxy`.
- [otc-trade-proposal.json](examples/descriptors/splice/otc-trade-proposal.json) — `Splice.Testing.Apps.TradingApp:OTCTradeProposal`.
- [batching-utility.json](examples/descriptors/splice/batching-utility.json) — `Splice.Util.Token.Wallet.BatchingUtilityV2:BatchingUtility`.

Descriptors that must be rejected are test fixtures, not examples: [invalid-descriptors](src/describers/canton-prepared-transaction/__tests__/fixtures/invalid-descriptors) holds descriptors the schema rejects, and its `beyond-schema` directory holds descriptors the schema accepts and the parser rejects, because the schema checks only the root of a path and cannot relate a placeholder to its field. The parser rejects each of them. The file name is the defect. The tests run every one through the schema and through the parser `clearSign` uses. [examples/README.md](examples/README.md) says what the examples are, and [the describer's README](src/describers/canton-prepared-transaction/README.md) says what each test covers.

## The descriptor document

A descriptor is one JSON object. [canton-clear-signing.schema.json](../../api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json), in `api-specs`, checks its structure, and [that package's README](../clear-signing-lib/README.md#the-meta-schema) is the specification. This section is the map of the document: what the top-level keys are, and what each one holds. [examples/descriptors/canton-internal/ping.json](examples/descriptors/canton-internal/ping.json) is a complete example.

A descriptor must be I-JSON (RFC 7493): no duplicate member names on any level, well-formed Unicode, and numbers an IEEE 754 double represents, so integers are limited to 53 bits. A processor must reject a descriptor that is not, and `clearSign` does. The one leniency of this implementation: a member name repeated with an equal value is accepted, because no reader can read it two ways. No Unicode normalization is mandated: a processor must not normalize, or decode and re-encode, in a way that changes code points.

The object has two keys that are not sections, `$schema` and `$comment`, and four sections: `context`, `metadata`, `display` and `signatures`.

`$schema` is required. Its value is the `$id` of the schema file, `https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json`. `clearSign` reads it first, and ignores a descriptor whose `$schema` is missing or names another schema, such as the earlier `v1`: that descriptor binds to nothing, so it is not `invalid`. `parseDescriptor` and an upload to the gateway reject it.

`$comment` is optional. It is a note for a person reading the file. `clearSign` ignores it.

### `context`

`context` says what this descriptor binds to. It has one member, whose name is the kind of binding. The only binding is `preparedTransaction`, and it has a single field, `template`, which has three fields, all required:

- `packageId`, the package ID as 64 lowercase hex digits.
- `moduleName`, the dotted module name, such as `Canton.Internal.Ping`.
- `entityName`, the template name in that module, such as `Ping`.

A descriptor binds to a root only when all three equal that root's template ID. [The descriptors](#the-descriptors) under Input describes the binding.

### `metadata`

`metadata` describes the descriptor file itself. It does not describe the transaction.

`version`, `publisher` and `name` are required. `version` is the semver of this descriptor's wording, independent of the schema version. `publisher` and `name` are the claimed author and a human-readable title. A signature does not check that claim; see [Verification](#verification).

`url` is optional. It is a URI with more information about the publisher or the application.

`enums` is optional. It is a set of named tables used by the `enum` format, described with the formats below. Each table has at least one entry. A key is a Daml constructor name, or the strings `true` and `false` for a `Bool`. The value is the text shown to the user.

### `display`

`display` is how a root of the bound template is shown. It has one field, `formats`, which has two fields:

- `create`, one operation, used when the root is a create.
- `exercises`, a list of one or more exercise entries, used when the root is an exercise.

At least one of the two must be present. A create root whose descriptor has no `create`, or an exercise root whose list has no matching entry, is [`undescribed`](#undescribed).

An operation, whether `create` or `exercise`, has:

- `intent`, required. The sentence used when `interpolatedIntent` is absent. It cannot contain `{` or `}`, so it cannot contain a placeholder.
- `interpolatedIntent`, optional. The same kind of sentence with `{path}` placeholders, such as `{#.amount}`. Each placeholder is the `path` of a field of this same operation that selects one value, and is replaced by that field's formatted value. `{{` and `}}` are a literal brace. When this field is absent, `clearSign` shows `intent`. When it is present and a placeholder cannot be filled, the sentence is "The descriptor does not match this transaction." and the status is `unfilled`.
- `fields`, optional. The ordered rows that accompany the sentence. Omitting it means the operation shows a sentence and no rows. Each row is resolved from the prepared transaction and rendered with its `format`. A path that is missing, or a value the format refuses, gives that row an error. When the field is a placeholder in `interpolatedIntent`, the status is `unfilled`. When it is not, the status stays `described` and the description is not complete.

An exercise entry has those three, plus:

- `choice`, required. The choice name, exactly.
- `interface`, optional. It has `moduleName` and `entityName`, and an optional `packageId`. Leave `packageId` out if it's unambiguous which interface is meant. Set `packageId` to match only that interface package specifically. An entry that sets it is preferred over one that does not. An entry with no `interface` matches the choice and is the fallback for that choice when no entry names the node's interface. An entry for one interface does not match a node exercised through another, or through none.

No two exercise entries may share a choice and the same interface. A set `packageId` is part of that identity, so one entry may name the package and another may omit it.

### A field

Each element of `fields` is one value to show.

`path` is required. It names the value, as described under Paths. `label` is the text in front of the value. When `label` is omitted, the path is shown. `format` selects how the value is rendered. When `format` is omitted, the value is shown with `raw`. `optional` is a boolean. Set it when the path may be `None`: `None` is then the word `None`, and a `Some` is shown with `format`. Without `optional`, `None` fails the field. For a path that selects several values, `optional` and `format` apply to each element.

`params` is allowed only when `format` is `enum`, and then it is required. It has one field, `$ref`, whose value is `$.metadata.enums.` followed by the table's name.

### Paths

A path starts with a root:

- `#.` starts at the create argument, or at the choice argument of an exercise, such as `#.amount`. Every data path starts with it.
- `@.contract.` starts at the create argument of the contract being exercised. It is valid on an exercise only.
- `@.contractId`, `@.signatories`, `@.stakeholders`, `@.synchronizerId` and `@.actAs` read the prepared transaction on both a create and an exercise. `@.actingParties`, `@.choiceObservers` and `@.consuming` exist only on an exercise. They take no further steps. A party list is shown with `raw`.

After `#.` or `@.contract.` comes a name, then any number of steps:

- `.name` selects the record field of that name, or the payload of a variant whose constructor is that name. A different constructor fails the field.
- `["key"]` selects that entry of a text map. The key is a JSON string, so a quote or a backslash inside it is written with a JSON escape.
- `[n]` selects element `n` of a list, counting from 0, and `[-n]` the `n`th element from the end. An index outside the list fails the field.
- `[]` selects every element of a list, and `[a:b]` the elements from `a` up to but not including `b`. A bound that is left out is the start or the end of the list, a negative bound counts from the end, and bounds are clamped to the list. `[:]` is not a step.
- A final `length` on a list or a text map is the number of elements, as an integer.

A list step follows the previous step directly, as `#.legs[0]`, never `#.legs.[0]`. It applies to lists only: on a text map, or anything else, it fails the field.

`Some` is unwrapped at every step, including several `Some`s wrapped around each other, and list elements. `None` at any step makes the value `None`. The ledger also leaves a trailing `None` field out of a record, and a field that is not in the record is treated as `None`. A mistyped path looks the same.

A path with `[]` or a slice selects several values. It gives one row per selected element, as [Output](#output) describes, and it cannot be a placeholder. `[n]` selects one value and can be.

### Formats

`format` accepts only the Daml kinds named here. It does not coerce a value of another kind. A value that does not match fails the field.

- `string` shows a `Text` as a JSON string literal, in double quotes, so the text cannot pass as the descriptor's own wording.
- `number` shows an `Int64` as a canonical decimal (no leading zero, and not `-0`), or a `Numeric` as the ledger writes it: an optional minus, digits, a decimal point and digits, with at most 38 digits and at most 37 of them after the point.
- `boolean` shows a `Bool` as `true` or `false`.
- `party` shows a party identifier of 1 to 255 letters, digits, colons, minuses and underscores. A space is legal on the ledger and fails the field, so a party cannot extend the sentence.
- `contractId` shows a contract identifier in full.
- `dateTime` shows a `Time` as an ISO 8601 UTC timestamp with microseconds, or a `Date` as `YYYY-MM-DD`. A value outside Daml's range, 0001-01-01 to 9999-12-31, fails the field, here and under `raw`. The hasher refuses such a transaction first, so `clearSign` does not reach this.
- `duration` shows a `DA.Time` `RelTime` in days, hours, minutes and seconds, such as `1d 2h 0.5s`.
- `enum` shows the table entry for an enum constructor, a variant constructor with no payload, or a `Bool`. The table is the one named by `params`. A value missing from the table fails the field.
- `raw` shows any value: a record, list or map as JSON, a variant as an object keyed by its constructor, `Text` as a JSON string literal, and other scalars as they are. Every entry is written, in order. A text-map key or a record label that occurs twice is shown twice, as `{"to":"alice","to":"mallory"}`, never merged. A record field with an empty label is keyed by its position.

Text shown to the user, including labels, intents, enum entries, `publisher` and `name`, must contain a non-whitespace character, as ERC-7730 text is otherwise unrestricted. A stable `intent` also cannot contain a brace, so it cannot hold a placeholder.

Every string shown to the user is escaped before it is shown, not rejected when the descriptor is read: a control, format, line-separator or paragraph-separator character, a private-use character, a default-ignorable code point (such as the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, variation selectors and zero-width characters, which render blank), U+2800 (the blank Braille cell) and an unassigned code point are shown as `\u{...}`, and so is every nonspacing or enclosing mark after the second in a run. This holds for the wording of the descriptor and for a value or name read from the transaction alike. Characters that only look like others, such as a Cyrillic `С` in `USDС`, are not flagged.

### What the parser checks beyond the schema

JSON Schema cannot express the I-JSON rules above. [src/json/strict-json.ts](src/json/strict-json.ts) applies them before the schema runs. For example, `JSON.parse('{"to":"Bob","to":"Mallory"}')` returns `{ to: 'Mallory' }` without a word, and `JSON.parse('"\\ud800"')` returns a lone surrogate that UTF-8 encodes as U+FFFD, the same bytes as a different string. Both are rejected. It uses `lossless-json` to reject duplicate member names with differing values, malformed text and trailing data, and then checks the `JSON.parse` value for lone surrogates and non-finite numbers. A member named `__proto__` is an ordinary member: it is kept, and it does not change the object's prototype. `parseDescriptorText` is that parse followed by the schema.

The format has no limit on length, size or nesting, as ERC-7730 has none. The canonicalizer (`canonicalize`) has no depth limit. The strict parser recurses, so a document nested deeper than the JavaScript stack is reported as `nesting is too deep for this parser` instead of crashing. That is a limit of this implementation, not of the format.

[src/describers/canton-prepared-transaction/descriptor.ts](src/describers/canton-prepared-transaction/descriptor.ts) rejects a document the schema rejects. It then rejects a document the schema accepts when one of these is true: a path does not follow the syntax under Paths (the schema checks only its root), a path is declared twice in one operation, a `{path}` placeholder does not equal the path of a field of that operation, a placeholder's path selects several values, an enum reference does not name a table in `metadata`, or two exercise entries share a choice and interface. A descriptor that fails and still names a root's template leaves that root `invalid`. The other roots are still described.

### `signatures`

`signatures` is optional in the format and required by this implementation. It is an array of signatures over the descriptor with this array removed. Omitting it and sending an empty array mean the same: the descriptor has no signature. Each entry is an object:

- `scheme`, required. The schema allows only `ed25519`. A signature with any other value is not verified.
- `hashAlgorithm`, optional. A string. It is not supported. A signature that sets it fails verification. When it is omitted, the signature is over the canonical bytes. Ed25519 hashes internally.
- `signature`, required. The Ed25519 signature, standard base64 of 64 bytes.
- `publicKey`, required. The Ed25519 public key, standard base64 of 32 bytes.

Both must be canonical base64, as `decodeBase64` of `@canton-network/core-tx-hashing` accepts it: padded, and with the unused bits of the last character zero. Another encoding of the same bytes does not decode, and the signature is reported as `could not be decoded`.

No other field is allowed. The entries are independent, so their order does not matter.

### Signing a descriptor

The signed message is the descriptor with `signatures` removed. `$comment` and `$schema` are part of the message.

1. Parse the document as I-JSON, rejecting what [The descriptor document](#the-descriptor-document) forbids.
2. Remove the top-level `signatures` member entirely.
3. Serialize the result using JCS (RFC 8785), and encode that text as UTF-8.

If no hashing algorithm is given, the serialized JSON is input verbatim to the signing algorithm; otherwise it is hashed using the specified algorithm and that hash is provided as input. The resulting signature is placed in a JSON object representing the signature tuple, which in turn is placed in the `signatures` array of the descriptor.

```json
{
    "scheme": "...",
    "publicKey": "...",
    "signature": "..."
}
```

Formats depend on the algorithm in question.

| `scheme`  | Key Format                                     | Signature Format                                                                    | Remarks                                                                          |
| --------- | ---------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `ed25519` | 32-byte raw encoding (RFC 8032, Section 5.1.5) | 64 bytes (RFC 8032, Section 5.1.6). Verifiers must reject non-canonical S (S >= L). | Pure `ed25519` (RFC 8032), not `ed25519ph/ctx.` `hashAlgorithm` must be omitted. |

Keys and signatures are canonical base64, as described under [`signatures`](#signatures).

`signDescriptor(json, privateKey)` signs with any Ed25519 private key, given as a JWK, and appends the entry. `signingMessage` returns the bytes that are signed. `signWithReferenceKey`, from `@canton-network/core-clear-signing/testing`, signs with the reference key. [examples/sign-descriptors.ts](examples/sign-descriptors.ts) uses it to sign every file in [examples/descriptors](examples/descriptors).

### Verification

`clearSign` checks the signatures of each descriptor that binds to a root, before it parses that descriptor. A descriptor that binds to no root is not checked.

The semantics of verification is up to the implementation. In this specific implementation, a descriptor is verified when it has at least one signature and every signature verifies. A signature verifies when the signature bytes are valid for the embedded (in the descriptor) public key and that key is configured as a trusted key within the `clearSign` boundary, matched on scheme and key bytes. One signature from a key that is not in the list leaves the descriptor unverified, including when another signature is from a trusted key.

In general, the existence of one or more signatures does not indicate that a descriptor is trustworthy. Wallet implementers may include a truststore and verify signatures against those public keys. It is up to the implementer how this truststore is populated. Further, the semantics of this verification is out of scope. Possibilities include "at least one" or "M-of-N signatures must verify".

A root bound to an unverified descriptor has status `unverified`. `intent` is the generic sentence, `fields` is empty, and `descriptor` is absent. `reason` lists the problems, joined with `; `. The other roots are still described. `clearSign` does not throw.

A verified descriptor that then fails to parse leaves the root `invalid`. A descriptor that is both unsigned and malformed is `unverified`.

A signature establishes that the holder of the key signed these bytes. It does not establish that the wording is right, or that `publisher` is true.

### Trusted keys

In this implementation, the trusted keys are in a config file, [src/signature/trusted-keys.json](src/signature/trusted-keys.json):

```json
{
    "trustedKeys": [
        {
            "name": "examples",
            "scheme": "ed25519",
            "publicKey": "V/A31yyGvlKLPcxUQJC6r7kAiFzO8WKeYGO8CYteR1M="
        }
    ]
}
```

A deployment trusts the signer of a descriptor when the signer's public key is in that file. Removing a key is how a signature from it stops being accepted. There is no expiry and no revocation record.

The module is born with its keys:

- [src/signature/trusted-keys.ts](src/signature/trusted-keys.ts) imports the file statically. The build inlines it into the module, and the gateway's build inlines the module into its pages. Nothing is fetched or read at runtime. Changing the keys means rebuilding. A describer trusts `TRUSTED_KEYS` unless it is made with others: `createCantonPreparedTransactionDescriber({ trustedKeys })`, put in a registry with `createDescriberRegistry`, and passed to `clearSign` or `createClearSigner`.
- The file is validated when the module loads. Each entry has a non-empty `name`, `scheme` `ed25519`, and a `publicKey` that is canonical base64 of 32 bytes. No name and no key appears twice, and no other field is allowed. Anything else throws `TrustedKeysError`, so the module, and the page or gateway that loads it, fails instead of running with a wrong trust set. An empty list is valid: then no descriptor verifies.
- The loaded list is frozen and exported as `TRUSTED_KEYS`.

The repository holds no key that can sign a descriptor. The shipped config trusts one public key, named `examples`. [examples/sign-descriptors.ts](examples/sign-descriptors.ts) made it: the script generates a key, signs every example descriptor with it, writes its public half to the config, and ends without saving the private half. So the examples verify, and nothing else can be signed with that key. A deployment that relies on descriptor wording replaces the list with its own keys. The tests sign with a key made for the run, `createTestSigner()` from `@canton-network/core-clear-signing/testing`, and describe with a registry that trusts only that key.

`verifySignatures(json)` checks the embedded keys only. `verifySignatures(json, TRUSTED_KEYS)` is what `clearSign` calls. Storing a descriptor uses the first form, so a descriptor can be kept while the trusted keys change.

## Describers

`clearSign` does not know what a Canton prepared transaction is. It reads `payload.kind` and asks a `DescriberRegistry` for the `Describer` of that kind, with `getDescriberByKind`. A describer owns everything specific to its kind: the descriptor schema, how a descriptor binds to a payload, how values are shown, and how the payload is bound to its hash. Each lives in its own folder under [src/describers](src/describers), and the Canton one is [src/describers/canton-prepared-transaction](src/describers/canton-prepared-transaction).

A describer has three methods:

- `describe(payload, descriptors)` describes a payload of its kind;
- `supportsDescriptor(text)` is true when the text names the describer's descriptor schema;
- `checkDescriptor(text)` returns the `{ kind, bindingKey }` a descriptor is stored and found under when it can be stored, or the problems when it cannot. For Canton, `bindingKey` is `packageId:moduleName:entityName`.

`DescriberRegistry` is an interface, so a caller can supply its own: `createDescriberRegistry([...])` builds one from describers, `defaultDescriberRegistry` is the one `clearSign` and `clearSigner` use, and `createClearSigner(registry)` makes a `ClearSigner` over another. `getDescriberForDescriptor(text)` finds the describer a descriptor text names, which is how a descriptor is routed before its kind is known. What is shared by all describers stays outside `describers`: the `signature` and `json` folders, and the byte and error helpers.

## Usage

```typescript
import { clearSign } from '@canton-network/core-clear-signing'
import { SigningPayloadKind } from '@canton-network/core-clear-signing-lib'

// The three payload values are as /v2/interactive-submission/prepare returns them.
// descriptors is any number of descriptor documents, as JSON text.
const { operations } = await clearSign({
    payload: {
        kind: SigningPayloadKind.CantonPreparedTransaction,
        preparedTransaction,
        preparedTransactionHash,
        hashingSchemeVersion,
    },
    descriptors,
})
```

The request is described under [Input](#input), the result under [Output](#output), and the errors under [Errors](#errors). The types are those of `@canton-network/core-clear-signing-lib`: `ClearSignRequest`, `SigningPayload`, `ClearSigningResult`, `OperationDescription` and `ClearSigningError`.

The package exports:

- describing: `clearSign`, `clearSigner`, the `ClearSigner` that wraps it, and `ClearSignError`, the error `clearSign` rejects with;
- describers: the interfaces `Describer`, `DescriberRegistry`, `DescriptorBinding` and `DescriptorCheck`, `createDescriberRegistry`, `defaultDescriberRegistry`, `createClearSigner`, and `cantonPreparedTransactionDescriber`;
- Canton prepared-transaction descriptors: `parseDescriptorText`, `parseDescriptor`, `DescriptorError`, and the type `Descriptor`, the parsed document;
- strict JSON: `parseJsonStrict`, `StrictJsonError`, `canonicalize`, `CanonicalizeError`;
- signatures: `signDescriptor`, `signingMessage`, `verifySignatures`, and the types `DescriptorSignature`, `SignatureVerification` and `TrustedKey`;
- trusted keys: `TRUSTED_KEYS` and `TrustedKeysError`.

`@canton-network/core-clear-signing/testing` exports `createTestSigner`, which makes a key for the run and returns `sign`, the `trustedKeys` and a `registry` that trusts them.

### The examples

Three fixed transactions in [examples/](examples) call `clearSign` and print the sentences. Each exits with an error when the wording changes. Run them from the wallet repository:

```bash
pnpm exec tsx core/clear-signing/examples/ping.ts
pnpm exec tsx core/clear-signing/examples/allocation.ts
pnpm exec tsx core/clear-signing/examples/showcase.ts
```

[examples/ping.ts](examples/ping.ts) is one `Ping` create, described with [ping.json](examples/descriptors/canton-internal/ping.json). The sentence it requires is `intent` in that file:

> Ping "04d887dd-15b8-4954-8b79-a853811ce7cf" from v1-01-alice::1220ee2624190834dddf28f194685acee8f00cbde9ee0d211dae277f4d799884f289 to v1-01-alice::1220ee2624190834dddf28f194685acee8f00cbde9ee0d211dae277f4d799884f289

[examples/allocation.ts](examples/allocation.ts) is one `AllocationFactory_Allocate`, exercised through the V2 allocation-factory interface on `ExternalPartyAmuletRules`. The capture and [amulet-external-party-amulet-rules.json](examples/descriptors/splice/amulet-external-party-amulet-rules.json) are both splice-amulet 0.1.25. The sentence is one settlement of two legs, and it is `intent` in that file.

[examples/showcase.ts](examples/showcase.ts) is three roots in one transaction, described with that same factory descriptor and [amulet-allocation-v2.json](examples/descriptors/splice/amulet-allocation-v2.json):

1. A transfer through the factory on `ExternalPartyAmuletRules`.
2. An allocation through the same factory. The allocation contract that choice creates is a child, so it has no sentence of its own.
3. The withdrawal of an earlier allocation, exercised on `AmuletAllocationV2`.

The three sentences are `intents` in that file, in root order.

[examples/sign-descriptors.ts](examples/sign-descriptors.ts) signs every descriptor under [examples/descriptors](examples/descriptors) with a new key and trusts that key, as [Trusted keys](#trusted-keys) says. A descriptor cannot be changed by itself, because nothing can sign for the old key: change it, then run this. It signs all of them again, so every signature changes.

```bash
pnpm exec tsx core/clear-signing/examples/sign-descriptors.ts
```

## Input

`clearSign({ payload, descriptors }, registry?)`. `clearSign` hands the request to the describer its registry holds for `payload.kind`. The default registry has one describer, for `SigningPayloadKind.CantonPreparedTransaction`. A kind no describer supports is `UNSUPPORTED_PAYLOAD`, checked before anything else.

### The transaction

`payload.preparedTransaction` is the prepared transaction, base64, as `/v2/interactive-submission/prepare` returns `preparedTransaction`. The bytes are a protobuf `PreparedTransaction`.

The hasher refuses a message that contains a field number its definition does not have. That error is a `TxHashingError` with code `UNKNOWN_FIELD`. `clearSign` rejects with `HASH_UNVERIFIABLE`, carrying it as `cause`, before any sentence is produced. Decoding the bytes after the hash matches refuses the same fields. The codes the hasher can throw are listed in [the tx-hashing README](../tx-hashing/README.md).

A transaction with no `transaction` message, or with no roots, is refused by the hasher. A create, exercise, fetch, or query-by-key root whose template ID is missing is `MALFORMED_PAYLOAD`, thrown while the roots are read, and no operation is returned.

### The descriptors

`descriptors` is any number of JSON texts, valid or not. A text is parsed when it names a root. They are texts and not parsed documents because a descriptor is signed as text, and a duplicate member name is only visible there.

`$schema` is read first, leniently. A text whose `$schema` is missing or is not `https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json`, or that cannot be read as JSON at all, is ignored: it does not bind, and it does not count towards `more than one descriptor`. A root it would have bound to is `undescribed`, so ignoring fails closed.

Each remaining text is parsed strictly. A duplicate member name, a lone surrogate, or text that is not JSON leaves a bound root `invalid`. `reason` is that problem. `JSON.parse` is used only to find which root the bad text would have bound to. A text that cannot be read, or that names no root, is ignored.

A document binds to a root when `context.preparedTransaction.template.packageId`, `moduleName` and `entityName` are non-empty strings and all three equal that root's template ID. The comparison is exact, including the package ID. The key is `packageId:moduleName:entityName`.

A document is ignored when those three strings are missing or empty, or when no root has that template. A descriptor for a template that appears only as a child is ignored.

A document that names a root's template and fails the schema leaves that root `invalid`, after its signatures have been checked. `reason` is the parser's problems, joined with `; `. An upload through `setClearSigningDescriptor` rejects the same document instead of storing it.

A second document for the same three strings replaces that binding. The root is `invalid`, and `reason` is `more than one descriptor for template '<packageId:moduleName:entityName>'`. The first document is dropped. Another document for the same three strings leaves that same reason in place.

### The hash

`payload.preparedTransactionHash` is the hash the user is asked to approve: base64 of the 32-byte digest. `payload.hashingSchemeVersion` is the scheme it was computed under, as prepare returns it: `HASHING_SCHEME_VERSION_V2`, `HASHING_SCHEME_VERSION_V3` or `HASHING_SCHEME_VERSION_V4`. Any other value is `UNSUPPORTED_PAYLOAD`, before the transaction is hashed.

[src/describers/canton-prepared-transaction/hash.ts](src/describers/canton-prepared-transaction/hash.ts) hashes the bytes with `@canton-network/core-tx-hashing` under that scheme only. When the digest differs from `preparedTransactionHash`, `clearSign` rejects with `HASH_MISMATCH`. The message is `prepared transaction does not hash to '<preparedTransactionHash>' under <hashingSchemeVersion>`. The hash of the same transaction under another scheme does not match.

When the scheme refuses the transaction, `clearSign` rejects with `HASH_UNVERIFIABLE`. The hasher's own `TxHashingError` is the `cause`. A transaction with a contract key, for example, is refused by V2 with `cause` code `FIELD_NOT_COVERED_BY_SCHEME`.

Under V4 the hash also covers each exercise's `external_call_results`. No path reaches them. Like child nodes, they are taken as worded by the root's descriptor.

## Errors

`clearSign` rejects with a `ClearSignError`. Its `code` is one of the interface's `ClearSigningErrorCode`s:

| `code`                | When                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `UNSUPPORTED_PAYLOAD` | The payload's `kind` is not `canton-prepared-transaction`, or its `hashingSchemeVersion` is not V2, V3 or V4.     |
| `HASH_MISMATCH`       | The digest under `hashingSchemeVersion` does not equal `preparedTransactionHash`.                                 |
| `HASH_UNVERIFIABLE`   | The hashing scheme refuses the transaction. `cause` is the hasher's `TxHashingError`.                             |
| `MALFORMED_PAYLOAD`   | The hash matched and the bytes cannot be read: unknown fields, no `transaction`, or a root without a template ID. |

They are checked in that order. With the first three, no description is produced, and the transaction must not be approved on the strength of one. With the last, the hash is confirmed and only the description is missing. Every other problem is reported per root, in the result.

## Output

The result is one sentence and its rows for each root, in root order. Values are rendered as Formats describes, in the sentence and in the row. A `Text` is a JSON string literal, so the value stays distinct from the descriptor's own words.

The types are the interface's, in [@canton-network/core-clear-signing-lib](../clear-signing-lib/README.md). `ClearSigningResult` is `{ operations: OperationDescription[] }`. An operation is a create, an exercise or another root, told apart by `kind`. `choiceId` and `interface` exist only on an exercise. The result has no completeness flag: it is complete when every operation is `described` and no row has an `error`.

`kind`, `template`, and for an exercise `choiceId` and `interface`, are read from the transaction. A descriptor does not change which action is reported. Their strings, the generic intent built from them, and a `reason` that quotes the transaction are escaped as transaction values are, so a bidirectional or invisible character in a choice or module name is shown as `\u{...}`. The descriptor is bound with the unescaped names.

`template` is present on a create, an exercise, a fetch, and a query-by-key. It is absent on a rollback, on a root id that has no node, and on a node whose type is unset.

`descriptor` is set when a valid descriptor is bound to the template: a `described` root, an `unfilled` root, an `undescribed` root whose descriptor has no matching entry, and an `indescribable` exercise whose contract cannot be read. It is absent when no descriptor binds, and when the bound document is `invalid`. `name`, `publisher` and `version` are the descriptor's own metadata, and `url` is present when the descriptor has one. The signature covers them, so a verified descriptor's `publisher` is the one it was signed with. Whether the signing key belongs to that publisher is for the trusted-key list, as [Verification](#verification) describes.

`fields` is empty for `undescribed`, `invalid`, and `indescribable`. For `described` and `unfilled` the rows follow the fields, in the order the descriptor lists them. A field gives one row. A field whose path has `[]` or a slice gives one row per selected element, in list order, labelled with the field's label and the element's index in each list it was selected from, such as `Amount [0]` or `Amount [0][2]`; `[n]` adds no index. When it selects no element, it gives one row whose value is `[]`. When its path is `None` before the list is reached, it gives one row, as a single value would. A resolved row is `{ label, value }`. A failed row is `{ label, error }`, and one failed element does not fail the others. `label` is the field's label, or its path when the label is omitted.

A field error on a `described` operation leaves the status `described`, and `clearSign` still returns the result.

### `described`

`intent` is `interpolatedIntent` with each `{path}` replaced by that field's value. When `interpolatedIntent` is absent, `intent` is the stable sentence, and the fields are still resolved. A field error that is not a placeholder leaves the status `described`.

### `unfilled`

A placeholder's field has no value. `intent` is `The descriptor does not match this transaction.` `reason` names each failed placeholder, in order, as `placeholder '{path}' failed: <the field's error>`, joined with `; `. A placeholder whose path has no field is `placeholder '{path}' failed: has no field`. The rows still list what resolved and what failed.

### `undescribed`

No descriptor binds the template, or the bound descriptor has no `create` for a create, or no exercise entry matches the choice and interface. `intent` is `Create <module>:<entity>` or `Exercise <choice> on <module>:<entity>`. The module, entity and choice come from the transaction. `reason` is absent. `fields` is empty.

### `unverified`

The document bound to the template has no signature, or a signature that does not verify against a trusted key. `intent` is the same generic create or exercise sentence. `reason` is the signature problems joined with `; `. `fields` is empty. `descriptor` is absent, so the document's wording is not shown. The other roots are still described.

### `invalid`

The document bound to the template failed to parse, or more than one document names it. The signature check passed: an unsigned document is `unverified` and is not parsed. `intent` is the same generic create or exercise sentence. `reason` is the parser's problems joined with `; `, or `more than one descriptor for template '<packageId:moduleName:entityName>'`.

### `indescribable`

The root cannot be worded, and the other roots are still described.

A root that is not a create or an exercise has `intent` `Cannot describe <nodeType> node`. `nodeType` is `fetch`, `rollback`, `queryByKey`, `missing` when the root id has no v1 node, or `empty` when the node type is unset. `reason` is `root node '<nodeId>' is a '<nodeType>' node`.

An exercise whose contract cannot be read keeps the generic exercise sentence. `reason` is one of:

- `contract '<contractId>' occurs more than once`
- `contract '<contractId>' is neither an input contract nor created by the transaction`
- `contract '<contractId>' is '<packageName:module:entity>', not '<packageName:module:entity>'`

`clearSign` rejects while checking the hash, and while reading a transaction whose shape it cannot read, as [Errors](#errors) lists. A returned result is the description of every root, complete or not.

## From the screen to the signature

The signing provider signs the hash of the prepared-transaction bytes. The sentences are computed from those bytes, after the hash of the bytes has been checked against the hash the screen will submit.

### The remote approval page

The remote gateway's `/approve` page, [wallet-gateway/remote/src/web/frontend/approve/index.ts](../../wallet-gateway/remote/src/web/frontend/approve/index.ts), loads the stored prepared transaction and its stored hash, and the descriptor texts stored for the logged-in user. When the descriptor load throws, the list is empty. The page then calls `clearSign` with the stored bytes, that list, and the stored hash. The stored transaction does not record the scheme it was prepared with, so the page passes the first of V3 and V2 under which the bytes hash to the stored hash, or V3 when neither does, and `clearSign` then reports the mismatch. With an empty list, each create and each exercise comes back `undescribed`.

An upload on `/descriptors` sends the file text unchanged. The gateway keeps it only when the text parses strictly, the document is valid against the schema, and every signature verifies against the public key it contains. The signatures are checked on the strictly parsed JSON, as `clearSign` checks them. Deleting a stored descriptor uses the kind and binding key it was stored under, so a row that a later version of the parser rejects can still be deleted. Its card shows the parse error and a Delete button.

"What you are signing" renders `operations`. Each operation shows its `intent` and its rows. When the description is not complete, the section warns "Parts of this transaction are not described. Review the transaction JSON before approving." Below the operations is a checkbox, "I have reviewed the raw transaction and want to approve it anyway". Approve is disabled until it is ticked. It is cleared whenever the description changes. The same page shows the decoded transaction.

When `clearSign` rejects with `UNSUPPORTED_PAYLOAD`, `HASH_MISMATCH` or `HASH_UNVERIFIABLE`, approval is disabled. The page says "The transaction shown does not match the hash that would be signed. Approval is disabled."

A root whose descriptor is `unverified` or `invalid` keeps the generic sentence. The description is not complete, so the page warns that parts of the transaction are not described, and Approve waits for the checkbox. The untrusted wording is not shown.

When the hash matches and a later read of the transaction rejects with `MALFORMED_PAYLOAD`, the section reports that the transaction could not be described, quotes the error, and tells the user to review the transaction JSON. Approve waits for the same checkbox.

Approve submits the hash `clearSign` accepted. That is the stored hash.

A preview on the same page is a description of pasted bytes, and approval stays disabled. A preview has no hash from a participant, so the page hashes the bytes under V3 and passes that digest and scheme to `clearSign`. The notice is "This is a preview, not a transaction to sign. Nothing is submitted."

### Signing

`TransactionService.sign` in `@canton-network/core-wallet-services` loads the stored transaction and recomputes the hash of the stored bytes under the gateway's `hashingScheme.version`. When that setting is omitted, the scheme is V3. Signing is refused in either of these cases:

- The recomputed digest differs from the stored hash. The error is `Prepared transaction hash of transaction '<id>' does not match its content; refusing to sign`.
- The request carries `preparedTransactionHash`, and it is not canonical base64 of the recomputed digest. The error is `The approved hash of transaction '<id>' does not match the transaction; refusing to sign`.

`preparedTransactionHash` is optional in the `sign` request, so a client written before it existed still signs, after the first check. Both approval pages send it.

When the checks pass, it logs `Transaction signing approved` with the transaction id, the prepared-transaction hash, `approvedBy` set to `user`, whether the client's hash was checked (`clientHashChecked`), the user id, the party id, the signing provider, and the time. It then asks the signing provider to sign the stored bytes and the stored hash.

### A service account

`TransactionService.signAndExecute` is the path with no approval page. When the transaction is already awaiting an external signature, it refreshes that attempt. Otherwise it checks the stored hash against the stored bytes, logs the same record with `approvedBy` set to `service account`, and signs. It then submits the signed transaction. There is no page-submitted hash, and `clearSign` is not called.

### The browser extension

The extension approval page, [wallet-gateway/extension/entrypoints/approve/index.ts](../../wallet-gateway/extension/entrypoints/approve/index.ts), loads the stored transaction and hashes the bytes on screen with `hashForReview` from `@canton-network/core-tx-visualizer`. That tries V3 and then V2, and the stored hash selects the scheme. When no scheme reproduces the stored hash, or the hasher throws, approval is refused with "The transaction shown does not match the hash that would be signed. It cannot be approved." The page submits the hash it computed from those bytes. It does not call `clearSign`. `TransactionService.sign` then applies the same two checks and writes the same log.

## How it works

[src/describers/canton-prepared-transaction/describe.ts](src/describers/canton-prepared-transaction/describe.ts) does the following, in order.

1. **Check the payload** kind and hashing scheme, then **hash** the bytes, as Input describes. The implementation is [src/describers/canton-prepared-transaction/hash.ts](src/describers/canton-prepared-transaction/hash.ts).
2. **Decode** the same bytes to a `PreparedTransaction`, in [src/describers/canton-prepared-transaction/roots.ts](src/describers/canton-prepared-transaction/roots.ts). What throws here is listed under [The transaction](#the-transaction).
3. **Read the roots**, `transaction.roots` in order. Roots that are not a create or an exercise are kept, as [`indescribable`](#indescribable) lists.
4. **Index the contracts** an exercise can read. The index holds the v1 input contracts and every v1 create node in the transaction, root or child. A contract ID that occurs more than once is recorded and left out of the index. A later root can exercise a contract an earlier node created.
5. **Bind** each root template to its descriptor, as [The descriptors](#the-descriptors) describes. Its signatures are checked as [Verification](#verification) describes, and then [src/describers/canton-prepared-transaction/descriptor.ts](src/describers/canton-prepared-transaction/descriptor.ts) checks the schema.
6. **Select the entry.** A create uses `display.formats.create`. An exercise uses the `display.formats.exercises` entry, selected as the descriptor document describes.
7. **Resolve** each field in [src/describers/canton-prepared-transaction/path.ts](src/describers/canton-prepared-transaction/path.ts) and **format** it in [src/describers/canton-prepared-transaction/format.ts](src/describers/canton-prepared-transaction/format.ts), using the paths and formats above. **Interpolate** the sentence in [src/describers/canton-prepared-transaction/intent.ts](src/describers/canton-prepared-transaction/intent.ts). When `interpolatedIntent` is absent, the sentence is `intent`, and the fields are still resolved.

### The exercised contract

A path that starts with `@.contract.` reads the create argument of the contract the exercise acts on. The contract is looked up by contract ID in the index from step 4.

The contract's package name, module and entity must equal the exercise's. Its package ID may differ, because an upgrade keeps the package name and changes the package ID. The descriptor's own binding is still the package ID of the root's template, together with the module and entity.

A missing contract, a repeated contract ID, or a different package name, module or entity makes that root `indescribable`. `reason` names the contract ID. The other roots are still described.

### Roots and children

A child node is a consequence of its root's choice, and the root's descriptor is what words that consequence. A `create` entry on a child's template applies when that create is submitted as its own root. A submitter who acts as every signatory of that template can prepare such a root.

A token-standard command names an interface. The root node carries the template of the contract it is exercised on, such as `ExternalPartyAmuletRules`, and carries the interface in `interface_id`. The descriptor binds to that template. The exercise entry names the interface, as the descriptor document describes.

The root creates that [src/describers/canton-prepared-transaction/splice-contracts.test.ts](src/describers/canton-prepared-transaction/splice-contracts.test.ts) describes include a governance lock, its transfer and substitution proposals, a vote request, a balance update, a wallet transfer offer, a featured app right, a transfer preapproval, and the external-party amulet rules.
