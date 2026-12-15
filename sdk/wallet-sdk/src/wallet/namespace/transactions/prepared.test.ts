// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    signingScheme,
    verifySignedTxHash,
} from '@canton-network/core-signing-scheme'
import { expect, vi, describe, it } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import { PreparedTransaction } from './prepared.ts'

const preparedTransactionHash = btoa('h'.repeat(32))

const prepared = () =>
    new PreparedTransaction(
        mock.ctx,
        Promise.resolve({
            preparedTransaction: 'txn',
            preparedTransactionHash,
            hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V2' as const,
        }),
        vi.fn()
    )

describe('PreparedTransaction', () => {
    it('signs with Ed25519 when no public key is given', async () => {
        const { publicKey, privateKey } = createKeyPair()
        const signed = prepared().sign(privateKey)

        expect(signed.publicKey).toBe(undefined)
        expect(
            verifySignedTxHash(
                preparedTransactionHash,
                publicKey,
                await signed.signature()
            )
        ).toBe(true)
    })

    it('signs with ML-DSA-65 when given an ML-DSA-65 public key', async () => {
        const scheme = signingScheme('ml-dsa-65')
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const signed = prepared().sign(privateKey, { publicKey })

        expect(signed.publicKey).toBe(publicKey)
        expect(
            await scheme.verifySignedTxHash(
                preparedTransactionHash,
                publicKey,
                await signed.signature()
            )
        ).toBe(true)
    })
})
