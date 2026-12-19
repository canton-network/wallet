// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createKeyPair,
    signingScheme,
    verifySignedTxHash,
} from '@canton-network/core-signing-scheme'
import { expect, vi, describe, it } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import { signingAlgorithmOfSignature } from '../utils/signing.ts'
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
    it('signs with Ed25519 when given only a private key (deprecated)', async () => {
        const { publicKey, privateKey } = createKeyPair()
        // oxlint-disable-next-line typescript/no-deprecated
        const signed = prepared().sign(privateKey)

        // the Ed25519 public key is derived from the private key, for execute()'s checks
        expect(await signed.publicKey()).toBe(publicKey)
        expect(signingAlgorithmOfSignature(await signed.signature())).toBe(
            'ed25519'
        )
        expect(
            verifySignedTxHash(
                preparedTransactionHash,
                publicKey,
                await signed.signature()
            )
        ).toBe(true)
    })

    it('signs with Ed25519 when given an Ed25519 key pair', async () => {
        const keyPair = await signingScheme('ed25519').createKeyPair()
        const signed = prepared().sign(keyPair)

        expect(await signed.publicKey()).toBe(keyPair.publicKey)
        expect(
            await signingScheme('ed25519').verifySignedTxHash(
                preparedTransactionHash,
                keyPair.publicKey,
                await signed.signature()
            )
        ).toBe(true)
    })

    it('signs with ML-DSA-65 when given an ML-DSA-65 key pair', async () => {
        const scheme = signingScheme('ml-dsa-65')
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const signed = prepared().sign({ publicKey, privateKey })

        expect(await signed.publicKey()).toBe(publicKey)
        // execute() checks the signature is of the key's algorithm, from its length (3309 bytes)
        expect(signingAlgorithmOfSignature(await signed.signature())).toBe(
            'ml-dsa-65'
        )
        expect(
            await scheme.verifySignedTxHash(
                preparedTransactionHash,
                publicKey,
                await signed.signature()
            )
        ).toBe(true)
    })
})
