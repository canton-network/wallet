// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { fromDerSignature, toDerSignature } from './ecdsa.ts'
import {
    fingerprint,
    isLocalSigningAlgorithm,
    signingAlgorithmOf,
    signingScheme,
    toSpkiPublicKey,
    type LocalSigningAlgorithm,
    type SigningAlgorithm,
} from './signing-scheme.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

describe.each<{
    algorithm: LocalSigningAlgorithm
    spkiPublicKeyLength: number
    maxSignatureLength: number
}>([
    {
        algorithm: 'ecdsa-p256',
        spkiPublicKeyLength: 91,
        maxSignatureLength: 72,
    },
    {
        algorithm: 'ecdsa-p384',
        spkiPublicKeyLength: 120,
        maxSignatureLength: 104,
    },
])('$algorithm', ({ algorithm, spkiPublicKeyLength, maxSignatureLength }) => {
    const scheme = signingScheme(algorithm)

    it('creates an SPKI public key and a PKCS#8 private key of one key pair', async () => {
        const { publicKey, privateKey } = await scheme.createKeyPair()

        expect(base64ToBytes(publicKey)).toHaveLength(spkiPublicKeyLength)
        expect(signingAlgorithmOf(publicKey)).toBe(algorithm)
        expect(await scheme.getPublicKeyFromPrivate(privateKey)).toBe(publicKey)
    })

    it('signs and verifies with DER signatures', async () => {
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const signature = await scheme.signTransactionHash(TX_HASH, privateKey)
        const signatureBytes = base64ToBytes(signature)

        expect(signatureBytes[0]).toBe(0x30)
        expect(signatureBytes.length).toBeLessThanOrEqual(maxSignatureLength)
        expect(
            await scheme.verifySignedTxHash(TX_HASH, publicKey, signature)
        ).toBe(true)
    })

    it('signs the UTF-8 encoding of a message', async () => {
        const message = 'Grüezi 👋'
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const signature = await scheme.signMessage(message, privateKey)

        expect(
            await scheme.verifySignedTxHash(
                bytesToBase64(new TextEncoder().encode(message)),
                publicKey,
                signature
            )
        ).toBe(true)
    })

    it('is rejected with a different public key', async () => {
        const { privateKey } = await scheme.createKeyPair()
        const { publicKey } = await scheme.createKeyPair()
        const signature = await scheme.signTransactionHash(TX_HASH, privateKey)

        expect(
            await scheme.verifySignedTxHash(TX_HASH, publicKey, signature)
        ).toBe(false)
    })

    it.each([
        ['r || s instead of DER', new Uint8Array(64).fill(1)],
        [
            'DER with a trailing byte',
            Uint8Array.from([0x30, 6, 2, 1, 1, 2, 1, 1, 0]),
        ],
    ])('rejects a signature that is %s', async (_case, signature) => {
        const { publicKey } = await scheme.createKeyPair()

        expect(
            await scheme.verifySignedTxHash(
                TX_HASH,
                publicKey,
                bytesToBase64(signature)
            )
        ).toBe(false)
    })

    it.each<[string, () => Promise<unknown>]>([
        [
            'a private key of another algorithm',
            async () =>
                scheme.signTransactionHash(
                    TX_HASH,
                    (await signingScheme('ed25519').createKeyPair()).privateKey
                ),
        ],
        [
            'a bare 32-byte private key',
            () =>
                scheme.signTransactionHash(
                    TX_HASH,
                    bytesToBase64(new Uint8Array(32).fill(1))
                ),
        ],
        [
            'a public key of another algorithm',
            async () =>
                scheme.verifySignedTxHash(
                    TX_HASH,
                    (await signingScheme('ed25519').createKeyPair()).publicKey,
                    bytesToBase64(new Uint8Array(70))
                ),
        ],
    ])('rejects %s', async (_case, call) => {
        await expect(call()).rejects.toThrow()
    })

    it('has the fingerprint of its SPKI public key as given', async () => {
        const { publicKey } = await scheme.createKeyPair()
        const key = base64ToBytes(publicKey)
        const hashInput = new Uint8Array(4 + key.length)
        new DataView(hashInput.buffer).setUint32(0, 12)
        hashInput.set(key, 4)
        const hash = new Uint8Array(
            await globalThis.crypto.subtle.digest('SHA-256', hashInput)
        )

        expect(await fingerprint(publicKey)).toBe(
            `1220${Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
        )
    })
})

describe('DER signatures', () => {
    const rs = (r: number[], s: number[]) => {
        const signature = new Uint8Array(64)
        signature.set(r, 32 - r.length)
        signature.set(s, 64 - s.length)
        return signature
    }

    it.each([
        ['small integers', rs([1], [2]), [0x30, 6, 2, 1, 1, 2, 1, 2]],
        [
            'integers with the high bit set',
            rs([0x80], [0xff, 0]),
            [0x30, 9, 2, 2, 0, 0x80, 2, 3, 0, 0xff, 0],
        ],
        ['zero', rs([], []), [0x30, 6, 2, 1, 0, 2, 1, 0]],
    ])('encodes %s minimally', (_case, signature, der) => {
        expect([...toDerSignature(signature)]).toEqual(der)
        expect(fromDerSignature(Uint8Array.from(der), 32)).toEqual(signature)
    })

    it('round-trips full-size integers', () => {
        const signature = new Uint8Array(64).fill(0xab)

        expect(fromDerSignature(toDerSignature(signature), 32)).toEqual(
            signature
        )
    })

    it.each([
        ['a wrong sequence length', [0x30, 7, 2, 1, 1, 2, 1, 2]],
        ['a missing integer', [0x30, 3, 2, 1, 1]],
        ['an empty integer', [0x30, 5, 2, 0, 2, 1, 2]],
        ['a wrong integer tag', [0x30, 6, 4, 1, 1, 2, 1, 2]],
        [
            'an integer longer than the curve',
            [0x30, 37, 2, 33, ...Array.from({ length: 33 }, () => 1), 2, 1, 2],
        ],
    ])('rejects %s', (_case, der) => {
        expect(fromDerSignature(Uint8Array.from(der), 32)).toBeUndefined()
    })
})

describe('an ecdsa-p256 PKCS#8 private key without its public key', () => {
    // RFC 5915 leaves the public key out as optional; Java's encoders do
    const PKCS8_PREFIX_WITHOUT_PUBLIC_KEY =
        // PrivateKeyInfo: version 0, id-ecPublicKey with prime256v1
        '3041020100301306072a8648ce3d020106082a8648ce3d030107' +
        // ECPrivateKey: version 1 and d only
        '042730250201010420'
    const withoutPublicKey = (privateKey: string) => {
        const d = base64ToBytes(privateKey).subarray(36, 68)
        return bytesToBase64(
            Uint8Array.from([
                ...PKCS8_PREFIX_WITHOUT_PUBLIC_KEY.match(/../g)!.map((byte) =>
                    parseInt(byte, 16)
                ),
                ...d,
            ])
        )
    }

    it('signs and derives the public key', async () => {
        const scheme = signingScheme('ecdsa-p256')
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const shortPrivateKey = withoutPublicKey(privateKey)
        const signature = await scheme.signTransactionHash(
            TX_HASH,
            shortPrivateKey
        )

        expect(base64ToBytes(shortPrivateKey)).toHaveLength(67)
        expect(await scheme.getPublicKeyFromPrivate(shortPrivateKey)).toBe(
            publicKey
        )
        expect(
            await scheme.verifySignedTxHash(TX_HASH, publicKey, signature)
        ).toBe(true)
    })
})

describe('an ecdsa-secp256k1 public key', () => {
    // Created and fingerprinted with Node's crypto
    const publicKey =
        'MFYwEAYHKoZIzj0CAQYFK4EEAAoDQgAEsdneI+QIGhYpsIUnWEBJJvHrEM1D/U5c5bmHoHhG80DqjR7VZzVXfVwcu3w3VRgvMqkMVb7QJX1yWWdSaxdj+g=='

    it('is recognised', async () => {
        expect(signingAlgorithmOf(publicKey)).toBe('ecdsa-secp256k1')
        expect(toSpkiPublicKey(publicKey)).toBe(publicKey)
        expect(await fingerprint(publicKey)).toBe(
            '1220ddb99c3f480ea5ce10d368f9cf69b72e54b2fa40ab22369737a50adaf7ddf0f9'
        )
    })

    it('has no signing scheme here', () => {
        const algorithm: SigningAlgorithm = 'ecdsa-secp256k1'

        expect(isLocalSigningAlgorithm(algorithm)).toBe(false)
        expect(() => signingScheme(algorithm as LocalSigningAlgorithm)).toThrow(
            'Unsupported signing algorithm: ecdsa-secp256k1'
        )
    })

    it('is not a raw key', () => {
        expect(() =>
            signingAlgorithmOf(
                bytesToBase64(base64ToBytes(publicKey).subarray(-65))
            )
        ).toThrow()
    })
})
