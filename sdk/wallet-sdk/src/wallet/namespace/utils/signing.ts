// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    cantonSigningSpecs,
    isLocalSigningAlgorithm,
    signingAlgorithmOf,
    signingScheme,
    signTransactionHash,
    type KeyPair,
    type PublicKey,
    type SigningAlgorithm,
} from '@canton-network/core-signing-scheme'
import { base64ToBytes } from '@canton-network/core-types'

/** The Ledger API key and signature specs of a public key's signing algorithm. */
export const ledgerSigningSpecsOf = (publicKey: PublicKey) =>
    cantonSigningSpecs[signingAlgorithmOf(publicKey)]

/** Algorithms whose signatures have a fixed length. ECDSA signatures are DER, of varying length. */
type FixedLengthSignatureAlgorithm = Exclude<
    SigningAlgorithm,
    `ecdsa-${string}`
>

/** Byte length of a signature of each algorithm with fixed-length signatures, which tells them apart. */
const SIGNATURE_LENGTHS = {
    ed25519: 64,
    'ml-dsa-65': 3309,
} as const satisfies Record<FixedLengthSignatureAlgorithm, number>

const hasFixedLengthSignatures = (
    algorithm: SigningAlgorithm
): algorithm is FixedLengthSignatureAlgorithm =>
    Object.hasOwn(SIGNATURE_LENGTHS, algorithm)

/**
 * The signing algorithm of a base64 signature, from its length: 64 bytes for
 * Ed25519 and 3309 bytes for ML-DSA-65 (FIPS 204). An ECDSA signature does not
 * tell its algorithm: use {@link signingAlgorithmOfSignatureBy} with the public key.
 */
export const signingAlgorithmOfSignature = (
    signature: string
): FixedLengthSignatureAlgorithm => {
    const length = base64ToBytes(signature).length
    const algorithm = (
        Object.keys(SIGNATURE_LENGTHS) as FixedLengthSignatureAlgorithm[]
    ).find((alg) => SIGNATURE_LENGTHS[alg] === length)
    if (algorithm === undefined) {
        throw new Error(
            `A signature of ${length} bytes is not a signature of a supported signing algorithm. An ECDSA signature needs the public key that signed it`
        )
    }
    return algorithm
}

/**
 * Whether the bytes are DER: a SEQUENCE of the two INTEGERs r and s (RFC 3279).
 * Checks only this structure, not the sizes of r and s for the curve.
 */
const isDerEcdsaSignature = (bytes: Uint8Array): boolean => {
    // ECDSA signatures are shorter than 128 bytes, so every DER length is a single byte
    if (bytes[0] !== 0x30 || bytes[1] !== bytes.length - 2) {
        return false
    }
    let offset = 2
    for (let integer = 0; integer < 2; integer++) {
        const length = bytes[offset + 1]
        if (bytes[offset] !== 0x02 || !length) {
            return false
        }
        offset += 2 + length
    }
    return offset === bytes.length
}

/**
 * The signing algorithm of a signature made with the private key of `publicKey`.
 * Throws if the signature is not of that key's algorithm, for example an Ed25519
 * signature for an ML-DSA-65 key or an ECDSA signature that is not DER, so the
 * mismatch fails before the ledger rejects it.
 */
export const signingAlgorithmOfSignatureBy = (
    signature: string,
    publicKey: PublicKey
): SigningAlgorithm => {
    const keyAlgorithm = signingAlgorithmOf(publicKey)
    const bytes = base64ToBytes(signature)
    if (
        cantonSigningSpecs[keyAlgorithm].signatureFormat ===
            'SIGNATURE_FORMAT_DER' &&
        !isDerEcdsaSignature(bytes)
    ) {
        throw new Error(
            `The signature is not DER, but the public key is an ${keyAlgorithm} key, whose signatures must be DER`
        )
    }
    if (
        hasFixedLengthSignatures(keyAlgorithm) &&
        bytes.length !== SIGNATURE_LENGTHS[keyAlgorithm]
    ) {
        throw new Error(
            `The signature has ${bytes.length} bytes, but the public key is a ${keyAlgorithm} key, whose signatures have ${SIGNATURE_LENGTHS[keyAlgorithm]} bytes`
        )
    }
    return keyAlgorithm
}

/**
 * Signs a base64 transaction or topology hash with the algorithm of the key pair's
 * public key.
 */
export const signHash = async (
    hash: string,
    { publicKey, privateKey }: KeyPair
): Promise<string> => {
    const algorithm = signingAlgorithmOf(publicKey)
    if (!isLocalSigningAlgorithm(algorithm)) {
        throw new Error(
            `Cannot sign with ${algorithm} keys here: sign with the signing provider that holds the key`
        )
    }
    return algorithm === 'ed25519'
        ? signTransactionHash(hash, privateKey)
        : signingScheme(algorithm).signTransactionHash(hash, privateKey)
}
