// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { generateKeyPairSync } from 'crypto'

import naclUtil from 'tweetnacl-util'
import { describe, expect, it } from 'vitest'

import {
    createMlDsa65KeyPair,
    mlDsa65PublicKeyFromDer,
    mlDsa65PublicKeyToDer,
    signTransactionHashMlDsa65,
    verifySignedTxHashMlDsa65,
} from './ml-dsa.ts'

const TX_HASH = 'iL6weD45T2EoaZutQpBjdKtkGX0mDbBbsM/utRi6OsI='

describe('createMlDsa65KeyPair', () => {
    it('returns a DER SPKI public key and 4032-byte secret key', () => {
        const { publicKey, privateKey } = createMlDsa65KeyPair()
        expect(naclUtil.decodeBase64(publicKey)).toHaveLength(1974)
        expect(naclUtil.decodeBase64(privateKey)).toHaveLength(4032)
    })

    it('is deterministic for a given seed', () => {
        const seed = new Uint8Array(32).fill(7)
        expect(createMlDsa65KeyPair(seed)).toEqual(createMlDsa65KeyPair(seed))
    })
})

describe('ML-DSA-65 DER encoding', () => {
    it('matches the SubjectPublicKeyInfo encoding of Node crypto', () => {
        const nodeDer = new Uint8Array(
            generateKeyPairSync('ml-dsa-65').publicKey.export({
                type: 'spki',
                format: 'der',
            })
        )

        const raw = mlDsa65PublicKeyFromDer(nodeDer)
        expect(mlDsa65PublicKeyToDer(raw)).toEqual(nodeDer)
    })

    it('rejects keys of wrong length or algorithm', () => {
        expect(() => mlDsa65PublicKeyToDer(new Uint8Array(32))).toThrow()
        expect(() => mlDsa65PublicKeyFromDer(new Uint8Array(1974))).toThrow()
    })
})

describe('signTransactionHashMlDsa65', () => {
    it('produces a 3309-byte signature that verifies', () => {
        const { publicKey, privateKey } = createMlDsa65KeyPair()
        const signature = signTransactionHashMlDsa65(TX_HASH, privateKey)
        expect(naclUtil.decodeBase64(signature)).toHaveLength(3309)
        expect(verifySignedTxHashMlDsa65(TX_HASH, publicKey, signature)).toBe(
            true
        )
    })

    it('is rejected with a different public key', () => {
        const { privateKey } = createMlDsa65KeyPair()

        const { publicKey: otherPublicKey } = createMlDsa65KeyPair()
        const signature = signTransactionHashMlDsa65(TX_HASH, privateKey)
        expect(
            verifySignedTxHashMlDsa65(TX_HASH, otherPublicKey, signature)
        ).toBe(false)
    })
})
