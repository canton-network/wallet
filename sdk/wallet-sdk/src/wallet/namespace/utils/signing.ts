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
 * The signing algorithm of a signature made with the private key of `publicKey`.
 * Throws if the signature is not of that key's algorithm, for example an Ed25519
 * signature for an ML-DSA-65 key, so the mismatch fails before the ledger rejects it.
 */
export const signingAlgorithmOfSignatureBy = (
    signature: string,
    publicKey: PublicKey
): SigningAlgorithm => {
    const keyAlgorithm = signingAlgorithmOf(publicKey)
    if (!hasFixedLengthSignatures(keyAlgorithm)) {
        return keyAlgorithm
    }
    const length = base64ToBytes(signature).length
    if (length !== SIGNATURE_LENGTHS[keyAlgorithm]) {
        throw new Error(
            `The signature has ${length} bytes, but the public key is a ${keyAlgorithm} key, whose signatures have ${SIGNATURE_LENGTHS[keyAlgorithm]} bytes`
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
