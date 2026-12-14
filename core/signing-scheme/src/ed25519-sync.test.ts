// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { base64ToBytes, bytesToBase64 } from '@canton-network/core-types'
import nacl from 'tweetnacl'
import { describe, expect, it } from 'vitest'

import {
    createKeyPair,
    getPublicKeyFromPrivate,
    signMessage,
    signTransactionHash,
    verifySignedTxHash,
} from './ed25519-sync.ts'

const TX_HASH =
    '88beb0783e394f6128699bad42906374ab64197d260db05bb0cfeeb518ba3ac2'

describe('getPublicKeyFromPrivate', () => {
    it('derives the matching public key', () => {
        const { publicKey, privateKey } = createKeyPair()

        expect(getPublicKeyFromPrivate(privateKey)).toBe(publicKey)
    })
})

describe('signTransactionHash', () => {
    it('produces a signature that verifySignedTxHash accepts', () => {
        const { publicKey, privateKey } = createKeyPair()
        const signature = signTransactionHash(TX_HASH, privateKey)

        expect(verifySignedTxHash(TX_HASH, publicKey, signature)).toBe(true)
    })

    it('is rejected by verifySignedTxHash with a different public key', () => {
        const { privateKey } = createKeyPair()
        const { publicKey: otherPublicKey } = createKeyPair()
        const signature = signTransactionHash(TX_HASH, privateKey)

        expect(verifySignedTxHash(TX_HASH, otherPublicKey, signature)).toBe(
            false
        )
    })
})

describe('signMessage', () => {
    it('signs a UTF-8 message with the private key', () => {
        const message = 'message'
        const { publicKey, privateKey } = createKeyPair()
        const signature = signMessage(message, privateKey)

        expect(
            nacl.sign.detached.verify(
                new TextEncoder().encode(message),
                base64ToBytes(signature),
                base64ToBytes(publicKey)
            )
        ).toBe(true)
    })
})

describe('verifySignedTxHash', () => {
    it('rejects an invalid signature', () => {
        const { publicKey } = createKeyPair()
        const invalidSignature = bytesToBase64(
            Uint8Array.from({ length: nacl.sign.signatureLength }, () => 0)
        )

        expect(verifySignedTxHash(TX_HASH, publicKey, invalidSignature)).toBe(
            false
        )
    })

    it('rejects a signature of the wrong length', () => {
        const { publicKey } = createKeyPair()

        expect(
            verifySignedTxHash(
                TX_HASH,
                publicKey,
                bytesToBase64(new Uint8Array(10))
            )
        ).toBe(false)
    })
})
