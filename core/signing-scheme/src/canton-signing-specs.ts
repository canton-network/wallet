// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { SigningAlgorithm } from './signing-scheme.ts'

/** Canton's name of a signing key spec */
export type SigningKeySpec =
    | 'SIGNING_KEY_SPEC_EC_CURVE25519'
    | 'SIGNING_KEY_SPEC_ML_DSA_65'
    | 'SIGNING_KEY_SPEC_EC_P256'
    | 'SIGNING_KEY_SPEC_EC_P384'
    | 'SIGNING_KEY_SPEC_EC_SECP256K1'

/** Canton's name of a signing algorithm spec */
export type SigningAlgorithmSpec =
    | 'SIGNING_ALGORITHM_SPEC_ED25519'
    | 'SIGNING_ALGORITHM_SPEC_ML_DSA_65'
    | 'SIGNING_ALGORITHM_SPEC_EC_DSA_SHA_256'
    | 'SIGNING_ALGORITHM_SPEC_EC_DSA_SHA_384'

/** Canton's name of a signature format */
export type SignatureFormat = 'SIGNATURE_FORMAT_CONCAT' | 'SIGNATURE_FORMAT_DER'

/** Canton's names of each signing algorithm, as its crypto protos and the Ledger API use them. */
export const cantonSigningSpecs = {
    ed25519: {
        keySpec: 'SIGNING_KEY_SPEC_EC_CURVE25519',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ED25519',
        signatureFormat: 'SIGNATURE_FORMAT_CONCAT',
    },
    'ml-dsa-65': {
        keySpec: 'SIGNING_KEY_SPEC_ML_DSA_65',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ML_DSA_65',
        signatureFormat: 'SIGNATURE_FORMAT_CONCAT',
    },
    'ecdsa-p256': {
        keySpec: 'SIGNING_KEY_SPEC_EC_P256',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_EC_DSA_SHA_256',
        signatureFormat: 'SIGNATURE_FORMAT_DER',
    },
    'ecdsa-p384': {
        keySpec: 'SIGNING_KEY_SPEC_EC_P384',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_EC_DSA_SHA_384',
        signatureFormat: 'SIGNATURE_FORMAT_DER',
    },
    'ecdsa-secp256k1': {
        keySpec: 'SIGNING_KEY_SPEC_EC_SECP256K1',
        signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_EC_DSA_SHA_256',
        signatureFormat: 'SIGNATURE_FORMAT_DER',
    },
} as const satisfies Record<
    SigningAlgorithm,
    {
        keySpec: SigningKeySpec
        signingAlgorithmSpec: SigningAlgorithmSpec
        signatureFormat: SignatureFormat
    }
>
