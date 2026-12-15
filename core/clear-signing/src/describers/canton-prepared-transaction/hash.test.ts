// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { HashingSchemeVersion } from '@canton-network/core-ledger-proto'
import { computePreparedTransactionHash } from '@canton-network/core-tx-hashing'
import { bytesToBase64 } from '@canton-network/core-types'
import { describe, expect, it } from 'vitest'

import { fromBase64 } from '../../bytes.ts'
import glLockCreate from './__tests__/fixtures/splice/gl-lock-create.json'
import createAndExercise from './__tests__/fixtures/v2-create-and-exercise.json'
import { hashesTo, hashingScheme } from './hash.ts'

function hexToBase64(hex: string): string {
    const bytes = new Uint8Array(hex.length / 2)
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    }
    return bytesToBase64(bytes)
}

// Protobuf field 999, wire type varint, value 1. Concatenated messages decode as one.
const UNKNOWN_FIELD = Uint8Array.from([0xb8, 0x3e, 0x01])

describe('hashesTo', () => {
    it('accepts the hash under the scheme that reproduces it', async () => {
        const v2Hash = hexToBase64(createAndExercise.expected.hash)
        await expect(
            hashesTo(
                createAndExercise.preparedTransaction,
                v2Hash,
                HashingSchemeVersion.V2
            )
        ).resolves.toBe(true)
        await expect(
            hashesTo(
                glLockCreate.preparedTransaction,
                glLockCreate.preparedTransactionHash,
                hashingScheme(glLockCreate.hashingSchemeVersion)
            )
        ).resolves.toBe(true)
    })

    it('rejects the hash of the same transaction under another scheme', async () => {
        const v2Hash = hexToBase64(createAndExercise.expected.hash)
        await expect(
            hashesTo(
                createAndExercise.preparedTransaction,
                v2Hash,
                HashingSchemeVersion.V3
            )
        ).resolves.toBe(false)
        const v3Hash = bytesToBase64(
            await computePreparedTransactionHash(
                createAndExercise.preparedTransaction,
                HashingSchemeVersion.V3
            )
        )
        expect(v3Hash).not.toBe(v2Hash)
        await expect(
            hashesTo(
                createAndExercise.preparedTransaction,
                v3Hash,
                HashingSchemeVersion.V3
            )
        ).resolves.toBe(true)
    })

    it('rejects a hash that belongs to another transaction', async () => {
        await expect(
            hashesTo(
                createAndExercise.preparedTransaction,
                btoa('x'.repeat(32)),
                HashingSchemeVersion.V2
            )
        ).resolves.toBe(false)
    })

    it('refuses a transaction with an unknown field', async () => {
        const tx = bytesToBase64(
            Uint8Array.from([
                ...fromBase64(createAndExercise.preparedTransaction),
                ...UNKNOWN_FIELD,
            ])
        )
        await expect(
            hashesTo(tx, btoa('x'.repeat(32)), HashingSchemeVersion.V2)
        ).rejects.toMatchObject({
            code: 'HASH_UNVERIFIABLE',
            cause: { name: 'TxHashingError', code: 'UNKNOWN_FIELD' },
        })
    })
})

describe('hashingScheme', () => {
    it.each([
        ['HASHING_SCHEME_VERSION_V2', HashingSchemeVersion.V2],
        ['HASHING_SCHEME_VERSION_V3', HashingSchemeVersion.V3],
        ['HASHING_SCHEME_VERSION_V4', HashingSchemeVersion.V4],
    ])('maps %s', (name, scheme) => {
        expect(hashingScheme(name)).toBe(scheme)
    })

    it.each([
        'HASHING_SCHEME_VERSION_UNSPECIFIED',
        'HASHING_SCHEME_VERSION_V5',
        'toString',
        3,
        undefined,
    ])('rejects %j as an unsupported payload', (name) => {
        expect(() => hashingScheme(name)).toThrow(
            expect.objectContaining({ code: 'UNSUPPORTED_PAYLOAD' })
        )
    })
})
