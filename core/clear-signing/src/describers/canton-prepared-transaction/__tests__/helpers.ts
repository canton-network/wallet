// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    SigningPayloadKind,
    type ClearSigningResult,
    type ClearSignRequest,
    type DescribedField,
    type HashingSchemeVersion as SchemeName,
    type OperationDescription,
    type SigningPayload,
} from '@canton-network/core-clear-signing-lib'
import {
    HashingSchemeVersion,
    PreparedTransaction,
    type Create,
    type Exercise,
    type Fetch,
    type Identifier,
    type Rollback,
} from '@canton-network/core-ledger-proto'
import { computePreparedTransactionHash } from '@canton-network/core-tx-hashing'
import { bytesToBase64 } from '@canton-network/core-types'

import { clearSign as clearSignWith } from '../../../clear-sign.ts'
import { createTestSigner } from '../../../testing/test-signer.ts'
import { type Descriptor, parseDescriptor, SCHEMA_ID } from '../descriptor.ts'

/** The key the tests sign with. It exists for this run only, and the repository holds no key. */
export const signer = await createTestSigner()
export const signWithTestKey = signer.sign

/** `clearSign` over a registry that trusts only `signer`. */
export const clearSign = (request: ClearSignRequest) =>
    clearSignWith(request, signer.registry)

/** Package of the templates in the core-tx-hashing vectors copied to fixtures/. */
export const VECTOR_PACKAGE =
    '7ac0650ef4d386a42bcbc7fe129f41806daa04063ff0970a5a3cdd6f4f829e68'
export const OWNER =
    'hash-vectors-owner::1220ed3b217454bb6df71539d8119d679210ef528ca8d36711779eb09d5d7337b095'
export const OTHER =
    'hash-vectors-other::122034539ff7a7f4d1754374fd16165642ea6eecb54acef3f7d32f67e188273f8916'

/** A descriptor for a template of the hash-vector fixtures. */
export function vectorDescriptor(
    entityName: string,
    formats: unknown,
    enums?: Record<string, Record<string, string>>
): Descriptor {
    return parseDescriptor({
        $schema: SCHEMA_ID,
        context: {
            preparedTransaction: {
                template: {
                    packageId: VECTOR_PACKAGE,
                    moduleName: 'HashVectors',
                    entityName,
                },
            },
        },
        metadata: {
            version: '1.0.0',
            publisher: 'test',
            name: entityName,
            ...(enums && { enums }),
        },
        display: { formats },
    })
}

/** A prepared transaction as the base64 the parser takes. */
export function encode(tx: PreparedTransaction): string {
    return bytesToBase64(PreparedTransaction.toBinary(tx))
}

// Named here because the ledger proto does not export `Node`, and its node-type union names
// `QueryByKey`, which is not exported either.
type V1NodeType =
    | { oneofKind: 'create'; create: Create }
    | { oneofKind: 'fetch'; fetch: Fetch }
    | { oneofKind: 'exercise'; exercise: Exercise }
    | { oneofKind: 'rollback'; rollback: Rollback }
    | { oneofKind: 'queryByKey'; queryByKey: { templateId?: Identifier } }
    | { oneofKind: undefined }

/** The v1 node type of a transaction's first root. */
export function rootNodeType(tx: PreparedTransaction): V1NodeType {
    const rootId = tx.transaction?.roots[0]
    const node = tx.transaction?.nodes.find((n) => n.nodeId === rootId)
    const versioned = node?.versionedNode
    if (versioned?.oneofKind !== 'v1') {
        throw new Error('root node has no v1 node')
    }
    return versioned.v1.nodeType
}

const SCHEMES = [
    ['HASHING_SCHEME_VERSION_V3', HashingSchemeVersion.V3],
    ['HASHING_SCHEME_VERSION_V2', HashingSchemeVersion.V2],
] as const

/**
 * The payload of a transaction, with its hash under the first scheme that can hash it, V3 then V2.
 * The fixtures hold transactions of both LF versions.
 */
export async function payloadOf(tx: string): Promise<SigningPayload> {
    let last: unknown
    for (const [name, scheme] of SCHEMES) {
        try {
            const digest = await computePreparedTransactionHash(tx, scheme)
            return payloadClaiming(tx, bytesToBase64(digest), name)
        } catch (err) {
            last = err
        }
    }
    throw last
}

/** The payload of a transaction that claims `hash` under `scheme`, which may not be its hash. */
export function payloadClaiming(
    tx: string,
    hash: string,
    scheme: SchemeName = 'HASHING_SCHEME_VERSION_V3'
): SigningPayload {
    return {
        kind: SigningPayloadKind.CantonPreparedTransaction,
        preparedTransaction: tx,
        preparedTransactionHash: hash,
        hashingSchemeVersion: scheme,
    }
}

/**
 * Describes a transaction after hashing it, as the approve page does.
 * Each descriptor is signed with the test key, so the tests exercise wording rather than the
 * trust check. A signature already on the descriptor is replaced.
 */
export async function described(
    tx: string,
    descriptors: readonly unknown[]
): Promise<ClearSigningResult> {
    const signed = await Promise.all(descriptors.map(attestOnce))
    return clearSign({
        payload: await payloadOf(tx),
        descriptors: signed.map((value) => JSON.stringify(value)),
    })
}

// Tests describe many transactions with the same descriptors, such as every Splice fixture with
// every Splice descriptor. Each descriptor object is signed once.
const attested = new WeakMap<object, Promise<unknown>>()

function attestOnce(json: unknown): Promise<unknown> {
    if (typeof json !== 'object' || json === null) return attest(json)
    let signed = attested.get(json)
    if (!signed) {
        signed = attest(json)
        attested.set(json, signed)
    }
    return signed
}

async function attest(json: unknown): Promise<unknown> {
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
        return json
    }
    const copy = { ...(json as Record<string, unknown>) }
    delete copy.signatures
    return signWithTestKey(copy)
}

/** True when every operation is `described` and no field has an `error`. */
export function isComplete({ operations }: ClearSigningResult): boolean {
    return operations.every(
        (op) =>
            op.status === 'described' && op.fields.every((f) => 'value' in f)
    )
}

/** The exercised choice, or undefined for a root that is not an exercise. */
export function choiceOf(op: OperationDescription | undefined) {
    return op?.kind === 'exercise' ? op.choiceId : undefined
}

/** The interface an exercise goes through, or undefined. */
export function interfaceOf(op: OperationDescription | undefined) {
    return op?.kind === 'exercise' ? op.interface : undefined
}

/** The intent of an operation, for assertions on its wording. */
export function intentText(op: OperationDescription | undefined): string {
    return op?.intent ?? ''
}

/** A field's value, or its error when it has none. */
export function shown(field: DescribedField | undefined): string | undefined {
    return field && ('value' in field ? field.value : field.error)
}
