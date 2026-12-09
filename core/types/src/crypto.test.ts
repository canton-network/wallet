// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { base64ToBytes, bytesToBase64, fingerprintPublicKey } from './index.ts'

describe('base64ToBytes', () => {
    it('decodes standard Base64 and ignores whitespace', () => {
        expect(base64ToBytes(' AAECAwQF\nBgc= ')).toEqual(
            Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7])
        )
    })

    it.each(['', ' ', 'a', 'not-base64!', 'AAAA==='])(
        'rejects malformed Base64: %j',
        (value) => {
            expect(() => base64ToBytes(value)).toThrow('Invalid Base64 value')
        }
    )
})

describe('fingerprintPublicKey', () => {
    it('creates a Canton public-key fingerprint', async () => {
        await expect(
            fingerprintPublicKey('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=')
        ).resolves.toBe(
            '122093aa96c5554371f0d1fd471ce282f3b590ab0758f35c124924c8e3715910bbe1'
        )
    })
})

describe('bytesToBase64', () => {
    it('encodes a byte array to standard Base64', () => {
        expect(bytesToBase64(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]))).toBe(
            'AAECAwQFBgc='
        )
    })

    it('encodes an empty byte array', () => {
        expect(bytesToBase64(new Uint8Array())).toBe('')
    })

    it('handles inputs larger than the 32 KiB chunk size', () => {
        const size = 0x8000 * 2 + 123
        const bytes = new Uint8Array(size)
        for (let i = 0; i < size; i++) {
            bytes[i] = i % 256
        }

        const encoded = bytesToBase64(bytes)

        expect(base64ToBytes(encoded)).toEqual(bytes)
    })
})
