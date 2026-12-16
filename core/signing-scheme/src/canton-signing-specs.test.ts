// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, expectTypeOf, it } from 'vitest'

import {
    cantonSigningSpecs,
    signingAlgorithmOf,
    signingScheme,
    type SignatureFormat,
    type SigningAlgorithm,
    type SigningAlgorithmSpec,
    type SigningKeySpec,
} from './index.ts'

describe('cantonSigningSpecs', () => {
    it('names the specs of each signing algorithm as Canton does', () => {
        expect(cantonSigningSpecs).toEqual({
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
        })
    })

    it('types the specs with Canton names', () => {
        expectTypeOf(
            cantonSigningSpecs['ml-dsa-65' as SigningAlgorithm].keySpec
        ).toExtend<SigningKeySpec>()
        expectTypeOf(
            cantonSigningSpecs['ed25519' as SigningAlgorithm]
                .signingAlgorithmSpec
        ).toExtend<SigningAlgorithmSpec>()
        expectTypeOf(
            cantonSigningSpecs['ed25519' as SigningAlgorithm].signatureFormat
        ).toExtend<SignatureFormat>()
    })

    it.each(['ed25519', 'ml-dsa-65', 'ecdsa-p256', 'ecdsa-p384'] as const)(
        'gives the specs of a %s public key through signingAlgorithmOf',
        async (algorithm) => {
            const { publicKey } = await signingScheme(algorithm).createKeyPair()

            expect(cantonSigningSpecs[signingAlgorithmOf(publicKey)]).toBe(
                cantonSigningSpecs[algorithm]
            )
        }
    )
})
