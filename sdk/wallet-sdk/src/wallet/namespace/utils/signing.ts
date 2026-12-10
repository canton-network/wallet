// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    signingScheme,
    signTransactionHash,
    type PrivateKey,
    type SigningAlgorithm,
} from '@canton-network/core-signing-lib'

export const DEFAULT_SIGNING_ALGORITHM: SigningAlgorithm = 'ed25519'

export const LEDGER_SIGNING_SPECS = {
    ed25519: {
        keyFormat: 'CRYPTO_KEY_FORMAT_RAW',
        keySpec: 'SIGNING_KEY_SPEC_EC_CURVE25519',
        signatureFormat: 'SIGNATURE_FORMAT_CONCAT',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ED25519',
    },
    'ml-dsa-65': {
        keyFormat: 'CRYPTO_KEY_FORMAT_DER_X509_SUBJECT_PUBLIC_KEY_INFO',
        keySpec: 'SIGNING_KEY_SPEC_ML_DSA_65',
        signatureFormat: 'SIGNATURE_FORMAT_CONCAT',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ML_DSA_65',
    },
} as const satisfies Record<
    SigningAlgorithm,
    {
        keyFormat: string
        keySpec: string
        signatureFormat: string
        signingAlgorithmSpec: string
    }
>

export const signHash = async (
    hash: string,
    privateKey: PrivateKey,
    algorithm: SigningAlgorithm = DEFAULT_SIGNING_ALGORITHM
): Promise<string> => {
    switch (algorithm) {
        case 'ed25519':
            return signTransactionHash(hash, privateKey)
        case 'ml-dsa-65':
            return signingScheme('ml-dsa-65').signTransactionHash(
                hash,
                privateKey
            )
        default:
            throw new Error(`Unsupported signing algorithm`)
    }
}
