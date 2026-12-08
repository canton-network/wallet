// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** The identity of a Daml template or interface, which a descriptor binds to exactly. */
export interface TemplateRef {
    packageId: string
    moduleName: string
    entityName: string
}

/**
 * The scheme a prepared transaction is hashed under, named as `/v2/interactive-submission/prepare`
 * returns `hashingSchemeVersion`, so the value is passed through unchanged.
 *
 * `HASHING_SCHEME_VERSION_V4` also covers the `external_call_results` of each exercise node.
 */
export type HashingSchemeVersion =
    | 'HASHING_SCHEME_VERSION_V2'
    | 'HASHING_SCHEME_VERSION_V3'
    | 'HASHING_SCHEME_VERSION_V4'

/**
 * The kinds of signing payload. A member's value is the string the `kind` of a payload holds.
 *
 * Further kinds may be added. An implementation rejects a kind it does not support with
 * `UNSUPPORTED_PAYLOAD`.
 */
export enum SigningPayloadKind {
    /** A Canton prepared transaction */
    CantonPreparedTransaction = 'canton-prepared-transaction',
}

/**
 * What the user is asked to sign, told apart by `kind`. Each kind carries everything needed to
 * bind the description to the hash that is signed.
 *
 * Further kinds may be added. An implementation rejects a kind it does not support with
 * `UNSUPPORTED_PAYLOAD`.
 */
export type SigningPayload = {
    kind: SigningPayloadKind.CantonPreparedTransaction
    /**
     * The prepared transaction, base64
     */
    preparedTransaction: string
    /** The hash the user is asked to approve, base64 of the digest. */
    preparedTransactionHash: string
    /** The scheme `preparedTransactionHash` was computed under, as prepare returns it. */
    hashingSchemeVersion: HashingSchemeVersion
}

/**
 * One row as shown to the user: a formatted value, or why it cannot be shown.
 *
 * A row is one value, not one field. A field whose path selects several list elements, with `[]`
 * or a slice, gives one row per element. Each row's label is the field's label followed by the
 * element's index in its list, such as `Amount [0]`.
 */
export type DescribedField =
    | { label: string; value: string }
    | { label: string; error: string }

/**
 * - `described`: `intent` is the descriptor's interpolated intent, or its stable intent when it
 *   has no interpolated one.
 * - `unfilled`: the descriptor has an interpolated intent and a placeholder's field could not be
 *   shown, so `intent` is a generic sentence saying the descriptor does not match the payload.
 *   `reason` names the placeholder. The descriptor is trusted and valid; the wording does not fit.
 * - `undescribed`: no descriptor words the operation, so `intent` is generic.
 * - `unverified`: the descriptor bound to the operation is not trusted, so `intent` is generic and
 *   `reason` says why. The descriptor's wording is not shown.
 * - `invalid`: the descriptor bound to the operation is not valid, or there is more than one, so
 *   `intent` is generic and `reason` says why.
 * - `indescribable`: the operation cannot be read, so `intent` is generic and `reason` says why.
 *
 * Further statuses may be added. A consumer treats a status it does not know as incomplete.
 */
export type OperationStatus =
    | 'described'
    | 'unfilled'
    | 'undescribed'
    | 'unverified'
    | 'invalid'
    | 'indescribable'

/**
 * How one unit of the payload is shown. For a `canton-prepared-transaction`, a unit is a root node.
 *
 * `kind`, `template`, `choiceId` and `interface` are read from the payload, so a descriptor
 * cannot change what the user is told is being done. `fields` and `descriptor` come from the
 * descriptor bound to `template`. `intent` does too, except when the status is not `described`:
 * then it is generic.
 *
 * Further kinds may be added. A consumer treats a kind it does not know as incomplete.
 */
export type OperationDescription = {
    status: OperationStatus
    /** The sentence the user reads. Text values from the payload are JSON-quoted. */
    intent: string
    /**
     * The rows of the fields the bound descriptor lists, in order. A field gives one row, or one row
     * per selected element when its path selects several, or a single row whose value is `[]` when
     * it selects none. Empty unless the status is `described` or `unfilled`.
     */
    fields: DescribedField[]
    /** Why the status is not `described`. Absent for `described` and `undescribed`. For display only. */
    reason?: string
    /**
     * The bound descriptor's claim about itself. Present only when a trusted, valid descriptor is
     * bound to the operation.
     */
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
          /** The exercised choice. */
          choiceId: string
          /** The interface the choice is exercised through, if any. */
          interface?: TemplateRef
      }
    | {
          /** A root that is neither a create nor an exercise. Absent when it carries no template. */
          kind: 'other'
          template?: TemplateRef
      }
)

/**
 * The description of a payload. A consumer treats it as complete when every operation is
 * `described`, no field of any operation has an `error`, and every `kind` and `status` is one the
 * consumer knows. An unknown `kind` or `status` makes the description incomplete.
 */
export interface ClearSigningResult {
    /**
     * One entry per unit of the payload. For a `canton-prepared-transaction`, one per root node,
     * in root order.
     */
    operations: OperationDescription[]
}

/**
 * Why `clearSign` rejected, in the order the conditions are checked.
 *
 * - `UNSUPPORTED_PAYLOAD`: the payload's `kind`, or a version it names, such as
 *   `hashingSchemeVersion`, is not one this implementation handles.
 * - `HASH_MISMATCH`: the payload does not hash to the hash it carries.
 * - `HASH_UNVERIFIABLE`: the payload cannot be hashed, so the hash cannot be checked.
 * - `MALFORMED_PAYLOAD`: the payload hashes correctly but cannot be read.
 *
 * With the first three, a description would not be bound to what is signed. A consumer must not
 * let the payload be approved on the strength of a description. With the last, the hash is
 * confirmed and only the description is missing.
 */
export type ClearSigningErrorCode =
    | 'UNSUPPORTED_PAYLOAD'
    | 'HASH_MISMATCH'
    | 'HASH_UNVERIFIABLE'
    | 'MALFORMED_PAYLOAD'

/** The error `clearSign` rejects with. */
export interface ClearSigningError extends Error {
    readonly code: ClearSigningErrorCode
}

export interface ClearSignRequest {
    /** What the user is asked to sign. */
    payload: SigningPayload
    /**
     * Clear-signing descriptors as JSON text; any number, valid or not. They are text, not parsed
     * documents, because a descriptor is signed as text and a duplicate member name is only visible
     * there.
     */
    descriptors: readonly string[]
}

/**
 * Describes a signing payload in words, before it is signed.
 *
 * An implementation words each unit of the payload with the clear-signing descriptor bound to it.
 * A descriptor is a JSON document that conforms to the meta-schema,
 * `canton-clear-signing.schema.json`. Whether a descriptor is trusted, for example by checking
 * its signatures against a set of keys, is up to the implementation.
 */
export interface ClearSigner {
    /**
     * Describes each unit of a signing payload.
     *
     * A descriptor whose `$schema` is missing, or names a schema the implementation does not
     * support, is ignored. It is not `invalid`, so a list can mix descriptors for several payload
     * kinds and schema versions.
     *
     * For a `canton-prepared-transaction`, each root node is described. Child nodes are
     * consequences of their root's choice, which the root's descriptor words. A descriptor binds to
     * a root by package ID, module and entity. Descriptors that bind to no root are ignored. A
     * descriptor that is not valid, not trusted, or ambiguous leaves only the roots it binds to
     * `invalid` or `unverified`; the other roots are still described. Under
     * `HASHING_SCHEME_VERSION_V4` the hash also covers each exercise's `external_call_results`.
     * No descriptor path reaches them. Like child nodes, they are taken as worded by the root's
     * descriptor, so they do not make a description incomplete.
     *
     * The description is only as trustworthy as its binding to what is signed, so the transaction
     * is described only when it hashes to `preparedTransactionHash` under `hashingSchemeVersion`.
     *
     * @returns the description of every unit of the payload, in payload order
     * @throws {ClearSigningError} when the payload cannot be described as a whole. Its `code`
     * says whether the hash is the problem.
     */
    clearSign(request: ClearSignRequest): Promise<ClearSigningResult>
}

/**
 * The versions of the clear-signing meta-schema this package supports. The schemas live in
 * `api-specs/clear-signing/<version>/` and are versioned independently of this package.
 * Adding a version here is a minor release of the package, removing one a major release.
 */
export const SUPPORTED_SCHEMA_VERSIONS = ['0.1.0'] as const

/** The `$id` of a meta-schema version, which a descriptor names in its `$schema` member. */
export const schemaId = (version: string): string =>
    `https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/${version}/canton-clear-signing.schema.json`
