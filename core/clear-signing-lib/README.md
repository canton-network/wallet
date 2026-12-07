# @canton-network/core-clear-signing-lib

The clear-signing interface, and the meta-schema of the clear-signing descriptor. The package has no implementation and no runtime dependencies. Its only runtime value is the enum `SigningPayloadKind`. An implementation, and the code that consumes one, depend on this package so that neither depends on the other.

Clear signing describes what a user is asked to sign in words, before it is signed. An implementation takes a signing payload and any number of descriptors. The payload is told apart by `kind`, and carries everything needed to bind the description to the hash that is signed. The only kind today is `canton-prepared-transaction`. The implementation returns one operation per unit of the payload: for a prepared transaction, one per root node, in root order.

The package contains:

- the interface `ClearSigner`, the enum `SigningPayloadKind`, and the types `ClearSignRequest`, `SigningPayload`, `HashingSchemeVersion`, `ClearSigningResult`, `OperationDescription`, `OperationStatus`, `DescribedField`, `TemplateRef`, `ClearSigningError` and `ClearSigningErrorCode`, exported from the package entry point;
- the constants `SUPPORTED_SCHEMA_VERSIONS` and `schemaId`, which tie the package to versions of the descriptor meta-schema. The schema itself lives in `api-specs` ([The meta-schema](#the-meta-schema)).

## Comparison to ERC-7730

| Area         | ERC-7730                                                                                                                                                | This package                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Binding      | Chain ID plus contract address, or an EIP-712 domain, plus a function signature or struct type.                                                         | `packageId` + module + entity, then `create` or a choice.                                                          |
| Intent text  | `intent` and `interpolatedIntent` with `{path}`. Falls back to `intent` if interpolation fails.                                                         | The same, but a failed placeholder gives a generic intent and the `unfilled` status.                               |
| Paths        | `#.` for the data, `@.` for the container, `$.` for the descriptor, and `[]`, `[n]`, `[a:b]` steps.                                                     | The same roots and list steps. `#.` is required, `@.` uses Canton's names, and `["key"]` selects a text-map entry. |
| Formats      | `raw`, `amount`, `tokenAmount`, `tokenTicker`, `addressName`, `nftName`, `date`, `duration`, `unit`, `enum`, `chainId`, `calldata` (nested) and others. | `string`, `number`, `boolean`, `party`, `contractId`, `dateTime`, `duration`, `enum`, `raw`.                       |
| Reuse        | `includes`, `$ref` definitions, shared metadata constants.                                                                                              | None. Each descriptor is standalone, and enums are per descriptor.                                                 |
| Trust        | None in the spec. Provenance is left to registries.                                                                                                     | Embedded Ed25519 signatures over JCS. The trust decision is left to the implementation.                            |
| Nested calls | The `calldata` format describes inner calls (multicall, etc.).                                                                                          | Roots only. Child nodes are taken as worded by the root's descriptor.                                              |

## The interface

```typescript
interface ClearSigner {
    clearSign(request: ClearSignRequest): Promise<ClearSigningResult>
}
```

`clearSign` describes a signing payload, before it is signed. It resolves with a description of every unit of the payload, or rejects with a `ClearSigningError` when the payload cannot be described as a whole.

```typescript
import {
    type ClearSigner,
    SigningPayloadKind,
} from '@canton-network/core-clear-signing-lib'

declare const signer: ClearSigner

const { operations } = await signer.clearSign({
    payload: {
        kind: SigningPayloadKind.CantonPreparedTransaction,
        preparedTransaction, // base64
        preparedTransactionHash, // base64 of the digest the user is asked to approve
        hashingSchemeVersion, // as contained in a prepared submission response, e.g. 'HASHING_SCHEME_VERSION_V2'
    },
    descriptors, // any number of descriptor documents, as JSON text
})
```

### Input

```typescript
interface ClearSignRequest {
    payload: SigningPayload
    descriptors: readonly string[]
}

type SigningPayload = {
    kind: SigningPayloadKind.CantonPreparedTransaction
    preparedTransaction: string
    preparedTransactionHash: string
    hashingSchemeVersion: HashingSchemeVersion
}

type HashingSchemeVersion =
    | 'HASHING_SCHEME_VERSION_V2'
    | 'HASHING_SCHEME_VERSION_V3'
    | 'HASHING_SCHEME_VERSION_V4'
```

`clearSign(request)` takes a `payload` and `descriptors`.

`payload` is what the user is asked to sign, told apart by `kind`. `kind` is a member of the enum `SigningPayloadKind`, whose value is the string the payload holds. Today the only member is `SigningPayloadKind.CantonPreparedTransaction`, `'canton-prepared-transaction'`. TypeScript accepts only the enum member, not the bare string. More kinds may be added. An implementation rejects a kind it does not support with `UNSUPPORTED_PAYLOAD`.

A `canton-prepared-transaction` payload has:

- `preparedTransaction`, the prepared transaction, base64, as `/v2/interactive-submission/prepare` returns `preparedTransaction`.
- `preparedTransactionHash`, the hash the user is asked to approve, base64 of the digest.
- `hashingSchemeVersion`, the scheme the hash was computed under, as prepare returns `hashingSchemeVersion`: `HASHING_SCHEME_VERSION_V2`, `HASHING_SCHEME_VERSION_V3` or `HASHING_SCHEME_VERSION_V4`. It is passed through unchanged. An implementation rejects a version it does not support with `UNSUPPORTED_PAYLOAD`.

Under `HASHING_SCHEME_VERSION_V4`, the hash also covers the `external_call_results` of each exercise node. These are the results of deterministic calls to participant extension services, which confirming participants replay. No descriptor path reaches them. Like child nodes, they are taken as worded by the root's descriptor, so they do not make a description incomplete.

`descriptors` is any number of JSON texts, valid or not. They are text because a descriptor is signed as text, and a duplicate member name is only visible there.

An implementation reads a descriptor's `$schema` first. A descriptor whose `$schema` is missing, or names a schema the implementation does not support, is ignored, not `invalid`. A list can therefore mix descriptors for several payload kinds and schema versions. A descriptor that is ignored leaves its root `undescribed`, so ignoring fails closed.

A descriptor does not name a payload kind. Its `context` names what it binds to, and each payload kind is described by descriptors with a particular binding:

| Payload `kind`                | Descriptor binding            | Binds to                                           |
| ----------------------------- | ----------------------------- | -------------------------------------------------- |
| `canton-prepared-transaction` | `context.preparedTransaction` | each root node whose template ID equals `template` |

A new payload kind that is described by descriptors adds a binding of its own, as a new member of `context`.

For a prepared transaction, a descriptor of a supported schema binds to a root when `context.preparedTransaction.template`'s `packageId`, `moduleName` and `entityName` all equal that root's template ID. A descriptor that binds to no root is ignored. A descriptor that binds to a root and is not valid leaves that root `invalid`. A second descriptor for a template that is already bound also leaves that root `invalid`.

The description is only as trustworthy as its binding to what is signed. An implementation describes the transaction only when it hashes to `preparedTransactionHash` under `hashingSchemeVersion`.

### Errors

```typescript
interface ClearSigningError extends Error {
    readonly code: ClearSigningErrorCode
}

type ClearSigningErrorCode =
    | 'UNSUPPORTED_PAYLOAD'
    | 'HASH_MISMATCH'
    | 'HASH_UNVERIFIABLE'
    | 'MALFORMED_PAYLOAD'
```

`clearSign` rejects when the payload cannot be described as a whole. The error carries a `code`. The conditions are checked in the order of the table:

| `code`                | Meaning                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `UNSUPPORTED_PAYLOAD` | The payload's `kind`, or a version it names, such as `hashingSchemeVersion`, is not one the implementation handles. |
| `HASH_MISMATCH`       | The payload does not hash to the hash it carries.                                                                   |
| `HASH_UNVERIFIABLE`   | The payload cannot be hashed, so the hash cannot be checked.                                                        |
| `MALFORMED_PAYLOAD`   | The payload hashes correctly but cannot be read.                                                                    |

With the first three, a description would not be bound to what is signed, so a consumer must not let the payload be approved on the strength of one. With the last, the hash is confirmed and only the description is missing.

Everything else is reported per operation, in the result, so that one bad descriptor does not stop the other operations from being described.

### Output

```typescript
interface ClearSigningResult {
    /** One entry per unit of the payload. For a prepared transaction, one per root node, in root order. */
    operations: OperationDescription[]
}

type OperationDescription = {
    status: OperationStatus
    intent: string
    fields: DescribedField[]
    reason?: string
    descriptor?: {
        name: string
        version: string
        publisher: string
        url?: string
    }
} & (
    | { kind: 'create'; template: TemplateRef }
    | {
          kind: 'exercise'
          template: TemplateRef
          choiceId: string
          interface?: TemplateRef
      }
    | { kind: 'other'; template?: TemplateRef }
)

type DescribedField =
    | { label: string; value: string }
    | { label: string; error: string }

interface TemplateRef {
    packageId: string
    moduleName: string
    entityName: string
}
```

For a prepared transaction, an operation is a create, an exercise or another root, told apart by `kind`. `kind`, `template`, and for an exercise `choiceId` and `interface`, are read from the transaction. A descriptor does not change which action is reported. `choiceId` and `interface` exist only on an exercise. An `other` root has a `template` only when it carries one. `intent`, `fields` and `descriptor` come from the bound descriptor, except that `intent` is generic when the status is not `described`. More kinds may be added for other payloads.

`status` is one of:

| `status`        | Meaning                                                                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `described`     | `intent` is the descriptor's interpolated intent, or its stable intent when it has none. `fields` holds the rows of the descriptor's fields, in the order it lists them.                                                                                                                               |
| `unfilled`      | The descriptor has an interpolated intent and a placeholder's field has no value. `intent` is a generic sentence saying the descriptor does not match the payload, and `reason` names each failed placeholder. The descriptor is trusted and valid. The rows still list what resolved and what failed. |
| `undescribed`   | No descriptor words the operation: none binds, or the bound one has no matching `create` or exercise entry. `intent` is generic and `fields` is empty.                                                                                                                                                 |
| `unverified`    | The descriptor bound to the operation is not trusted. `intent` is generic, `fields` is empty, `descriptor` is absent and `reason` says why.                                                                                                                                                            |
| `invalid`       | The descriptor bound to the operation is not valid, or more than one is. `intent` is generic, `fields` is empty and `reason` says why.                                                                                                                                                                 |
| `indescribable` | The operation cannot be worded: for a prepared transaction, the root is not a create or an exercise, or the contract an exercise acts on cannot be read. `intent` is generic and `reason` says why.                                                                                                    |

`reason` is for display. It is absent for `described` and `undescribed`.

A row is `{ label, value }`, or `{ label, error }` when the value cannot be shown. A field gives one row. A field whose path selects several list elements, with `[]` or a slice, gives one row per selected element, in list order. Each of those rows is labelled with the field's label followed by the element's index in its list, such as `Amount [0]`, or `Amount [0][2]` for nested lists. When such a path selects no elements, the field gives one row whose value is `[]`. A row error on a `described` operation leaves the status `described`. Text values from the payload are JSON-quoted in `intent` and in rows, so a value cannot pass as the descriptor's own wording.

A consumer treats the description as complete when every operation is `described`, no row has an `error`, and every `kind` and `status` is one the consumer knows. More kinds and statuses may be added, so an unknown `kind` or `status` makes the description incomplete.

`descriptor` is the bound descriptor's `metadata`: `name`, `version`, `publisher` and, when it has one, `url`. It is present only when a trusted, valid descriptor is bound to the operation.

Which descriptors are trusted is up to the implementation. `publisher` is part of the signed document, so a signature that verifies covers it. Whether the signing key belongs to that publisher is for the implementation's trust decision. A signature does not establish that the wording is right.

## The meta-schema

[canton-clear-signing.schema.json](../../api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json) is a JSON Schema 2020-12 document. It checks the structure of a descriptor and keeps its descriptions short, as ERC-7730's meta-schema does. This section is the specification of what a descriptor means, including the rules the schema does not check.

A descriptor names the schema's `$id`, `https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json`, in its `$schema` member. The schema requires `$schema` but does not pin its value: a processor reads `$schema` before it validates, and ignores a descriptor whose `$schema` it does not support.

### Schema versions

The schema and this package are versioned independently. The schema is a stable specification; the package is code that implements the interface around it.

- **Where it lives.** Each schema version has its own directory in [api-specs/clear-signing/](../../api-specs/clear-signing/), `0.1.0` today. The package does not ship the schema.
- **Identity.** The version is the path segment in `$id`, and `$id` is what a descriptor names in `$schema`. `schemaId(version)` returns it.
- **Immutable.** A published version is never edited. A change to the schema is a new version directory with a new `$id`, and earlier versions stay, because descriptors in circulation still name them.
- **What the package supports.** `SUPPORTED_SCHEMA_VERSIONS` lists the schema versions an implementation built on this package can read. A descriptor whose `$schema` is not in that list is ignored, as described above. A test checks that every listed version exists in `api-specs`, and that its `version` and `$id` match its directory.
- **How package releases follow.** Adding a schema version to `SUPPORTED_SCHEMA_VERSIONS` is a minor release of the package. Removing one is a major release. A schema change that alters what the package's types describe ships as a new schema version together with a package release that lists it.

A consumer that validates descriptors takes the schema from `api-specs` or fetches it by `$id`, and picks the version a descriptor names.

`$id` is the raw GitHub URL of the schema file on the `main` branch of the published repository, so it resolves to the document itself. Because a published version is never edited or moved, the URL stays valid for as long as the repository does.

### The document

A descriptor is one JSON object. It ties display text and typed fields to what a wallet is asked to sign, so that the wallet can describe it before it is signed. Besides `$schema` and an optional `$comment`, which has no effect, it has four sections:

- `context` says what the descriptor binds to.
- `metadata` describes the descriptor file, and holds the tables of the `enum` format.
- `display` says how each operation is shown.
- `signatures` holds signatures over the rest of the document.

A processor must also enforce these rules, which JSON Schema cannot express, before it applies the schema:

- The document is I-JSON (RFC 7493): no duplicate member names on any level, well-formed Unicode, and numbers an IEEE 754 double represents.
- No Unicode normalization is applied to the document, or to any text read from it.

After the schema, a processor must reject a path that does not follow the syntax under [Paths](#paths): the schema checks only its root. An implementation may reject more, such as a `{path}` placeholder that is not the path of a field of the same operation, or two exercise entries for the same choice and interface.

Text shown to the user, which is every label, intent, enum entry, `publisher` and `name`, must contain a character that is not whitespace.

### `context`

`context` has exactly one member, whose name is the kind of binding. A descriptor for another payload kind would bind with a member of its own. The only binding today is `preparedTransaction`, used for `canton-prepared-transaction` payloads. It holds a `template` naming one Daml template:

- `packageId`, the package ID as 64 lowercase hex digits;
- `moduleName`, the dotted module name, such as `Splice.ExternalPartyAmuletRules`;
- `entityName`, the template's name in the module.

The descriptor binds to a root when all three equal the root's template ID.

### `metadata`

- `version` is the descriptor's version, as semver. It is independent of the schema version.
- `publisher` is the descriptor's author, as the descriptor claims. A signature does not check that claim.
- `name` is a human-readable name for the descriptor.
- `url`, optional, is a URI with more information on the publisher or the application.
- `enums`, optional, holds named tables for the `enum` format. A table's name is a Daml name, and a field refers to it as `$.metadata.enums.NAME`. A table has at least one entry. Its keys are constructor names: of an enum, of a variant constructor without a payload, or `true` and `false` for a `Bool`. Its values are the text shown.

### `display`

`display` has `formats`, leaving room for future siblings such as `definitions` without breaking existing descriptors, as in ERC-7730.

For a prepared transaction, `display.formats` has `create`, one operation for a root that creates the template, and `exercises`, a list of one or more entries for roots that exercise a choice on it. At least one of the two is present.

An exercise entry is an operation with a `choice`, the choice's name, and an optional `interface`. `interface` has `moduleName` and `entityName`, and an optional `packageId`. A root is worded by:

- `create`, when the root is a create;
- the entry whose `choice` equals the exercised choice and whose `interface` matches the root's interface. An `interface` matches when its `moduleName` and `entityName` equal those of the root's interface ID, and its `packageId` does too when it is set. An entry that sets `packageId` is preferred to one that does not.
- when the root is exercised through an interface that no entry names, the entry for that choice without an `interface`. An entry with an `interface` never matches a root exercised through another interface, or through none.

A root that no entry words is not left out: it is `undescribed`, and the wallet shows a generic description or refuses.

### Operations and fields

An operation has:

- `intent`, required: the sentence shown when there is no `interpolatedIntent`. It contains no `{` or `}`, so it has no placeholder.
- `interpolatedIntent`, optional: the sentence with `{path}` placeholders, such as `{#.amount}`. Each placeholder is the path of a field of the same operation, and is replaced by that field's formatted value. `{{` and `}}` are literal braces. When a placeholder cannot be filled, the sentence is not shown and the operation is `unfilled`. A path that selects several values cannot be a placeholder.
- `fields`, optional: the values shown with the sentence, in order.

A field has:

- `path`, required: the value shown, as described under [Paths](#paths).
- `label`, optional: the text shown before the value. It defaults to the path. For a path that selects several values, each row's label is followed by the element's index, as described under [Output](#output).
- `format`, optional: how the value is shown, as described under [Formats](#formats). It defaults to `raw`.
- `params`: allowed only with the `enum` format, and required with it. Its one member, `$ref`, names the table, such as `$.metadata.enums.Side`.
- `optional`: set when the value may be `None`. `None` is then shown as `None`, and a `Some` is shown with the format. Without it, `None` fails the field. For a path that selects several values, it applies to each element.

### Paths

A path names the value a field shows. Its root says where it starts:

- `#.` starts at the create argument, or at the choice argument of an exercise. Every data path starts with it, such as `#.amount`.
- `@.contract.` starts at the create argument of the contract an exercise acts on, such as `@.contract.owner`. It is data, reached through the container, and it is the only data root besides `#.`. It exists on an exercise only.
- The other `@.` paths read the payload's container, with Canton's own names: `@.contractId`, `@.signatories`, `@.stakeholders`, `@.synchronizerId` and `@.actAs`, and on an exercise only also `@.actingParties`, `@.choiceObservers` and `@.consuming`. They take no further steps.
- `$.` is a path into the descriptor itself, used by `params.$ref`. It is not a field path.

On a create, a path is a `#.` path or one of the container values of a create.

The syntax is:

```text
path      = data | container
data      = ("#." | "@.contract.") name step*
step      = "." name | "[" key "]" | "[]" | "[" int "]" | "[" int? ":" int? "]"
name      = a letter or underscore, then letters, digits or underscores
key       = a JSON string literal
int       = "0", or an optional "-" then a digit from 1 to 9, then digits
container = "@." followed by one of the container names
```

A slice has at least one bound: `[:]` is not a step. A list step follows the previous step directly, as `#.legs[0]`, never as `#.legs.[0]`.

A path is read step by step:

- A name selects a record field, or the payload of the variant constructor of that name. Another constructor fails the field.
- `["key"]` selects a text-map entry.
- A final `length` on a list or text map is its number of elements.
- `[]` selects every element of a list.
- `[n]` selects element `n` of a list, counting from 0, and `[-n]` selects the `n`th element from the end. Outside the list, it fails the field.
- `[a:b]` selects the elements of a list from `a` up to but not including `b`. A bound that is left out is the start or the end of the list, a negative bound counts from the end, and bounds are clamped to the list.
- A list step on anything other than a list fails the field.
- `Some` is unwrapped at every step, list elements included. `None` at any step, or a record field the ledger left out, makes the value `None`.

A path with `[]` or a slice selects several values, so it gives one row per element, as described under [Output](#output). It cannot be an `interpolatedIntent` placeholder; `[n]` and `[-n]` select one value and can be. A descriptor may show only part of a list. As in ERC-7730, there is no guard against that: whoever trusts a descriptor accepts what it shows.

The roots and list steps follow ERC-7730. The differences are deliberate:

- `#.` is required, where ERC-7730 also accepts a path with no root.
- Container values use Canton's names: `@.actAs` is a set of parties, not ERC-7730's single `@.from`.
- `["key"]` selects a text-map entry, which ERC-7730 has no equivalent for.
- List steps apply to lists only, never to text maps or to the bytes of a value.

### Formats

A format accepts only the Daml values named here. It does not convert a value of another kind: a value that does not match fails the field.

- `string` shows a `Text` as a JSON string literal, in double quotes.
- `number` shows an `Int64` as a canonical decimal, or a `Numeric` as its ledger decimal, with at most 38 digits and at most 37 of them after the point.
- `boolean` shows a `Bool` as `true` or `false`.
- `party` shows a party ID of 1 to 255 letters, digits, colons, minuses and underscores. Anything else, including a space, fails the field.
- `contractId` shows a contract ID in full.
- `dateTime` shows a `Time` as an ISO 8601 UTC timestamp with microseconds, or a `Date` as `YYYY-MM-DD`.
- `duration` shows a `DA.Time` `RelTime` in days, hours, minutes and seconds, such as `1d 2h 0.5s`.
- `enum` shows the text that the table named by `params.$ref` has for an enum constructor, a variant constructor without a payload, or a `Bool`. A value missing from the table fails the field.
- `raw` shows any value: a record, list or map as JSON, a variant as an object keyed by its constructor, a `Text` as a JSON string, and other values as they are.

### `signatures`

`signatures` is optional. Each entry signs the UTF-8 bytes of the RFC 8785 (JCS) canonical form of the descriptor with the `signatures` member removed. `$schema` and `$comment` are signed. The entries are independent, so their order does not matter.

An entry has:

- `scheme`, the signature scheme. The schema requires `ed25519`, which is the only scheme defined.
- `signature`, the signature in standard, padded base64: 64 bytes for `ed25519`.
- `publicKey`, the key that verifies it, in standard, padded base64: 32 bytes for `ed25519`.
- `hashAlgorithm`, optional: a hash applied to the canonical bytes before signing. None is defined yet, so a signature that sets it does not verify.

A signature shows who signed. Whether to trust the signer is the implementation's decision.

### Definitions

The schema's `$defs` come in two groups:

- Specific to prepared transactions: `context`, `preparedTransaction`, `template`, `display`, `formats`, `choice`, `exercise`, `interface`, `path` and `createPath`.
- Independent of the payload: `metadata`, `enums`, `operation`, `field`, `formatName`, `enumParameters`, `signatures`, `signature`, `identifier`, `displayText` and `stableIntent`. These are meant to be shared by descriptors for future payload kinds. Their formats are defined on Daml value kinds.

### Validating

```typescript
import Ajv2020 from 'ajv/dist/2020.js'

import schema from './api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json' with { type: 'json' }

const validate = new Ajv2020({ strict: false }).compile(schema)
```

The schema checks structure only. A processor applies the rules under [The document](#the-document) before and after it.
