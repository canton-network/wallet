// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    getPublicKeyFromPrivate,
    signingScheme,
} from '@canton-network/core-signing-scheme'
import { bytesToBase64 } from '@canton-network/core-types'

import { fromBase64 } from '../bytes.ts'
import { canonicalize, CanonicalizeError } from '../json/canonical-json.ts'

/** The only signature scheme a v1 descriptor can name. */
export const SIGNATURE_SCHEME = 'ed25519'

/** Standard base64 of a 64-byte Ed25519 signature. */
export const ED25519_SIGNATURE_PATTERN = /^[A-Za-z0-9+/]{86}==$/

/** Standard base64 of a 32-byte Ed25519 public key. */
export const ED25519_PUBLIC_KEY_PATTERN = /^[A-Za-z0-9+/]{43}=$/

/**
 * One signature over the descriptor with `signatures` removed.
 *
 * The signed bytes are the canonical JSON. Ed25519 hashes internally. `hashAlgorithm` is not
 * supported: a signature that sets it does not verify.
 */
export interface DescriptorSignature {
    scheme: 'ed25519'
    /** Standard base64 of the 64-byte Ed25519 signature. */
    signature: string
    /** Standard base64 of the 32-byte Ed25519 public key. */
    publicKey: string
}

/** A public key `clearSign` accepts, matched on scheme and key bytes. */
export interface TrustedKey {
    /** Listed in `signers` when a signature from this key verifies. */
    name: string
    scheme: 'ed25519'
    /** Standard base64 of the 32-byte Ed25519 public key. */
    publicKey: string
}

export type SignatureVerification =
    | { ok: true; signers: string[] }
    | { ok: false; problems: string[] }

const SIGNATURE_FIELDS = new Set([
    'scheme',
    'hashAlgorithm',
    'signature',
    'publicKey',
])

/**
 * The bytes a descriptor signature covers.
 *
 * `signatures` is removed first, so entries are independent of each other and of their order.
 * Everything else is covered, including `$schema` and `$comment`. The bytes are the UTF-8 of the
 * RFC 8785 form.
 */
export function signingMessage(json: unknown): Uint8Array {
    return new TextEncoder().encode(canonicalMessage(json))
}

/**
 * Appends an Ed25519 signature to `json`. An existing `signatures` array is kept, and each entry
 * still covers the descriptor with that array removed.
 *
 * `privateKey` is a private key of `@canton-network/core-signing-scheme`: base64 of the 32-byte
 * seed, as `signingScheme('ed25519').createKeyPair()` returns it.
 */
export async function signDescriptor(
    json: unknown,
    privateKey: string
): Promise<Record<string, unknown>> {
    if (!isJsonObject(json)) {
        throw new CanonicalizeError('descriptor must be a JSON object')
    }
    const existing = json.signatures
    if (existing !== undefined && !Array.isArray(existing)) {
        throw new CanonicalizeError('signatures must be an array')
    }
    const entry: DescriptorSignature = {
        scheme: SIGNATURE_SCHEME,
        signature: await signingScheme(SIGNATURE_SCHEME).signMessage(
            canonicalMessage(json),
            privateKey
        ),
        publicKey: getPublicKeyFromPrivate(privateKey),
    }
    return {
        ...json,
        signatures: [...(existing ?? []), entry],
    }
}

/**
 * Checks every signature on `json`.
 *
 * There must be at least one, and each one must verify against the public key it contains. When
 * `trusted` is given, that public key must also be in the list, matched on scheme and key bytes.
 * Omit `trusted` to check the embedded keys only, which is what storing a descriptor does: the
 * trusted list can change after the descriptor is stored.
 *
 * A failure is reported in `problems`. This does not throw for a descriptor that cannot be signed.
 */
export async function verifySignatures(
    json: unknown,
    trusted?: readonly TrustedKey[]
): Promise<SignatureVerification> {
    if (!isJsonObject(json)) {
        return { ok: false, problems: ['descriptor must be a JSON object'] }
    }
    if (!Object.hasOwn(json, 'signatures') || json.signatures === undefined) {
        return { ok: false, problems: ['descriptor has no signatures'] }
    }
    const signatures = json.signatures
    if (!Array.isArray(signatures)) {
        return { ok: false, problems: ['signatures must be an array'] }
    }
    if (signatures.length === 0) {
        return { ok: false, problems: ['descriptor has no signatures'] }
    }

    let message: string
    try {
        message = bytesToBase64(signingMessage(json))
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        return {
            ok: false,
            problems: [`descriptor cannot be canonicalized: ${message}`],
        }
    }

    const problems: string[] = []
    const signers: string[] = []
    for (const [index, entry] of signatures.entries()) {
        const where = `signatures[${index}]`
        const parsed = parseEntry(entry, where)
        if ('problems' in parsed) {
            problems.push(...parsed.problems)
            continue
        }
        if (
            !isCanonical(parsed.entry.publicKey, ED25519_PUBLIC_KEY_PATTERN) ||
            !isCanonical(parsed.entry.signature, ED25519_SIGNATURE_PATTERN)
        ) {
            problems.push(`${where}: signature could not be decoded`)
            continue
        }
        let verified = false
        try {
            verified = await signingScheme(SIGNATURE_SCHEME).verifySignedTxHash(
                message,
                parsed.entry.publicKey,
                parsed.entry.signature
            )
        } catch {
            verified = false
        }
        if (!verified) {
            problems.push(`${where}: signature does not verify`)
            continue
        }
        if (trusted === undefined) {
            signers.push(parsed.entry.publicKey)
            continue
        }
        const signer = trustedName(trusted, parsed.entry.publicKey)
        if (signer === undefined) {
            problems.push(`${where}: public key is not trusted`)
            continue
        }
        signers.push(signer)
    }
    if (problems.length > 0) return { ok: false, problems }
    return { ok: true, signers }
}

function parseEntry(
    entry: unknown,
    where: string
): { entry: DescriptorSignature } | { problems: string[] } {
    if (!isJsonObject(entry)) {
        return { problems: [`${where}: must be an object`] }
    }
    const problems: string[] = []
    for (const key of Object.keys(entry)) {
        if (!SIGNATURE_FIELDS.has(key)) {
            problems.push(`${where}: unexpected field '${key}'`)
        }
    }
    if (entry.scheme !== SIGNATURE_SCHEME) {
        problems.push(`${where}: scheme must be '${SIGNATURE_SCHEME}'`)
    }
    if (entry.hashAlgorithm !== undefined) {
        problems.push(`${where}: hashAlgorithm is not supported`)
    }
    if (
        typeof entry.signature !== 'string' ||
        !ED25519_SIGNATURE_PATTERN.test(entry.signature)
    ) {
        problems.push(`${where}: signature must be 64 bytes of base64`)
    }
    if (
        typeof entry.publicKey !== 'string' ||
        !ED25519_PUBLIC_KEY_PATTERN.test(entry.publicKey)
    ) {
        problems.push(`${where}: publicKey must be 32 bytes of base64`)
    }
    if (problems.length > 0) return { problems }
    return {
        entry: {
            scheme: SIGNATURE_SCHEME,
            signature: entry.signature as string,
            publicKey: entry.publicKey as string,
        },
    }
}

/**
 * The name of the trusted key that is `publicKey`. Canonical base64 has one encoding per key, so
 * the keys are compared as text. A trusted entry that is not canonical base64 of 32 bytes matches
 * nothing.
 */
function trustedName(
    trusted: readonly TrustedKey[],
    publicKey: string
): string | undefined {
    return trusted.find(
        (key) =>
            key.scheme === SIGNATURE_SCHEME &&
            key.publicKey === publicKey &&
            isEd25519PublicKey(key.publicKey)
    )?.name
}

/** Whether `value` is canonical standard base64 of a 32-byte Ed25519 public key. */
export function isEd25519PublicKey(value: string): boolean {
    return isCanonical(value, ED25519_PUBLIC_KEY_PATTERN)
}

function isCanonical(value: string, pattern: RegExp): boolean {
    if (!pattern.test(value)) return false
    try {
        fromBase64(value)
        return true
    } catch {
        return false
    }
}

function canonicalMessage(json: unknown): string {
    return canonicalize(withoutSignatures(json))
}

function withoutSignatures(json: unknown): unknown {
    if (!isJsonObject(json)) {
        throw new CanonicalizeError('descriptor must be a JSON object')
    }
    if (!Object.hasOwn(json, 'signatures')) return json
    // `Object.fromEntries` defines own data properties, so a member named `__proto__` stays in
    // the signed bytes and the copy's prototype stays `Object.prototype`.
    return Object.fromEntries(
        Object.entries(json).filter(([key]) => key !== 'signatures')
    )
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}
