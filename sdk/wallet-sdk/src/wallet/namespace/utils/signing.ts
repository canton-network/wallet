// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    signingAlgorithmOf,
    signingScheme,
    signTransactionHash,
    type PrivateKey,
    type PublicKey,
    type SigningAlgorithm,
} from '@canton-network/core-signing-scheme'

export const LEDGER_SIGNING_SPECS = {
    ed25519: {
        keySpec: 'SIGNING_KEY_SPEC_EC_CURVE25519',
        signatureFormat: 'SIGNATURE_FORMAT_CONCAT',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ED25519',
    },
    'ml-dsa-65': {
        keySpec: 'SIGNING_KEY_SPEC_ML_DSA_65',
        signatureFormat: 'SIGNATURE_FORMAT_CONCAT',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ML_DSA_65',
    },
} as const satisfies Record<
    SigningAlgorithm,
    {
        keySpec: string
        signatureFormat: string
        signingAlgorithmSpec: string
    }
>

/**
 *
 * The signing algorithm of a party's raw or SPKI public key.
 * Ed25519 when no key is given.
 */
export const signingAlgorithmOfParty = (
    publicKey: PublicKey | undefined
): SigningAlgorithm =>
    publicKey === undefined ? 'ed25519' : signingAlgorithmOf(publicKey)
/**
 *
 * The Ledger API key and signature specs of a party's public key
 */
export const ledgerSigningSpecsOf = (publicKey: PublicKey | undefined) =>
    LEDGER_SIGNING_SPECS[signingAlgorithmOfParty(publicKey)]

/**
 *
 * Signs a base64 transaction or topology hash with the algorithm of `publicKey`
 * The private key alone does not indicate which algorithm to use.
 */
export const signHash = async (
    hash: string,
    privateKey: PrivateKey,
    publicKey: PublicKey | undefined
): Promise<string> => {
    const algorithm = signingAlgorithmOfParty(publicKey)
    switch (algorithm) {
        case 'ed25519':
            return signTransactionHash(hash, privateKey)
        case 'ml-dsa-65':
            return signingScheme(algorithm).signTransactionHash(
                hash,
                privateKey
            )
        default: {
            const unsupported: never = algorithm
            throw new Error(
                `Unsupported signing algorithm ${String(unsupported)}`
            )
        }
    }
}
