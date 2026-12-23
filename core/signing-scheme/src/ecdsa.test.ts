// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { cantonSigningSpecs } from './canton-signing-specs.ts'
import {
    fingerprint,
    isLocalSigningAlgorithm,
    signingAlgorithmOf,
    signingScheme,
    toPkcs8PrivateKey,
    toSpkiPublicKey,
    type LocalSigningAlgorithm,
} from './signing-scheme.ts'

// Public keys created with Node's crypto, fingerprinted as Canton does: SHA-256
// of hash purpose 12 and the SPKI key
describe.each([
    {
        algorithm: 'ecdsa-p256',
        publicKey:
            'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEJOnYLrCwiPzjnvprHp9yEszNvQlfcO+HyThdAQwNDepImVNBeWlp2d3mPVF1Z2rHVlObdmhOxku7fx0yKluXYw==',
        fingerprint:
            '122044599c246e3f1849018d1582b3c3c4b24f997c7b6dd3dc77566353f5470eb4fa',
    },
    {
        algorithm: 'ecdsa-p384',
        publicKey:
            'MHYwEAYHKoZIzj0CAQYFK4EEACIDYgAED4CyEdit85c1eaht1AGuzM3Qqv1JhcnkVGmBR6WKgdp/IZ/mKitMsVUE/4qj4EhYKXmlFbdj+XbCVHAo1lRsliT+FDB1F/81GhvJZtDQEV4Q0KQY6S0vjb6IDXfmO/D9',
        fingerprint:
            '12202fc1610c7067df2a11ba625088faf56efbe7817ecdc3270d0bc9724e7b8e5d89',
    },
    {
        algorithm: 'ecdsa-secp256k1',
        publicKey:
            'MFYwEAYHKoZIzj0CAQYFK4EEAAoDQgAEsdneI+QIGhYpsIUnWEBJJvHrEM1D/U5c5bmHoHhG80DqjR7VZzVXfVwcu3w3VRgvMqkMVb7QJX1yWWdSaxdj+g==',
        fingerprint:
            '1220ddb99c3f480ea5ce10d368f9cf69b72e54b2fa40ab22369737a50adaf7ddf0f9',
    },
] as const)('an $algorithm public key', (key) => {
    it('is recognised', async () => {
        expect(signingAlgorithmOf(key.publicKey)).toBe(key.algorithm)
        expect(toSpkiPublicKey(key.publicKey)).toBe(key.publicKey)
        expect(await fingerprint(key.publicKey)).toBe(key.fingerprint)
        expect(cantonSigningSpecs[key.algorithm].signatureFormat).toBe(
            'SIGNATURE_FORMAT_DER'
        )
    })

    it('has no signing scheme here', () => {
        expect(isLocalSigningAlgorithm(key.algorithm)).toBe(false)
        expect(() =>
            signingScheme(key.algorithm as unknown as LocalSigningAlgorithm)
        ).toThrow(`Unsupported signing algorithm: ${key.algorithm}`)
        expect(() =>
            toPkcs8PrivateKey(
                '',
                key.algorithm as unknown as LocalSigningAlgorithm
            )
        ).toThrow(`Unsupported signing algorithm: ${key.algorithm}`)
    })

    it('is not recognised with a compressed point marker', () => {
        const bytes = base64ToBytes(key.publicKey)
        bytes[bytes.length - (key.algorithm === 'ecdsa-p384' ? 97 : 65)] = 0x02

        expect(() => signingAlgorithmOf(bytesToBase64(bytes))).toThrow()
    })

    it('is not accepted raw', () => {
        const raw = base64ToBytes(key.publicKey).subarray(
            key.algorithm === 'ecdsa-p384' ? -97 : -65
        )

        expect(() => signingAlgorithmOf(bytesToBase64(raw))).toThrow()
    })
})
