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

/**
 * Byte length of a signature of the algorithms whose signatures have a fixed
 * length, which tells them apart. ECDSA signatures are DER, of varying length.
 */
const SIGNATURE_LENGTHS: Partial<Record<SigningAlgorithm, number>> = {
    ed25519: 64,
    'ml-dsa-65': 3309,
}

/**
 * The signing algorithm of a base64 signature, from its length: 64 bytes for
 * Ed25519 and 3309 bytes for ML-DSA-65 (FIPS 204). An ECDSA signature does not
 * tell its algorithm: use {@link signingAlgorithmOfSignatureBy} with the public key.
 */
export const signingAlgorithmOfSignature = (
    signature: string
): SigningAlgorithm => {
    const length = base64ToBytes(signature).length
    const algorithm = (
        Object.keys(SIGNATURE_LENGTHS) as SigningAlgorithm[]
    ).find((alg) => SIGNATURE_LENGTHS[alg] === length)
    if (algorithm === undefined) {
        throw new Error(
            `A signature of ${length} bytes is not a signature of a supported signing algorithm; an ECDSA signature needs the public key that signed it`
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
    if (SIGNATURE_LENGTHS[keyAlgorithm] === undefined) {
        return keyAlgorithm
    }
    const signatureAlgorithm = signingAlgorithmOfSignature(signature)
    if (signatureAlgorithm !== keyAlgorithm) {
        throw new Error(
            `The signature is a ${signatureAlgorithm} signature, but the public key is a ${keyAlgorithm} key`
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
