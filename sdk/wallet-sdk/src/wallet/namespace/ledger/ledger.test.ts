// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { LedgerCommonSchemas } from '@canton-network/core-ledger-client-types'
import {
    createKeyPair,
    signingScheme,
    type PublicKey,
} from '@canton-network/core-signing-scheme'
import { describe, it, expect, beforeEach, vi } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import type { SDKContext } from '../../sdk.ts'
import { SignedTransaction } from '../transactions/signed.ts'

const defaultSignedTransactionResponse = {
    preparedTransaction: 'txn',
    preparedTransactionHash: 'hash',
    hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V2' as const,
}

const defaultSignature = 'signature'

const { ctx, ledgerProvider } = mock

class MockACSReader {
    raw = {
        read: vi.fn(),
    }
}

class MockSignedTransaction extends SignedTransaction {
    constructor(ctx: SDKContext, publicKey?: PublicKey) {
        super(
            ctx,
            Promise.resolve({
                response: defaultSignedTransactionResponse,
                signature: defaultSignature,
            }),
            undefined,
            publicKey
        )
    }
    response = vi.fn().mockResolvedValue(defaultSignedTransactionResponse)
    signature = vi.fn().mockResolvedValue(defaultSignature)
    execute = vi.fn()
}

class MockPreparedTransaction {}
class MockDarNamespace {}
class MockInternalLedgerNamespace {
    prepare = vi.fn()
}

vi.doMock('@canton-network/core-acs-reader', () => ({
    ACSReader: MockACSReader,
}))

vi.doMock('../transactions/prepared.ts', () => ({
    PreparedTransaction: MockPreparedTransaction,
}))

vi.doMock('./dar/index.ts', () => ({
    DarNamespace: MockDarNamespace,
}))

vi.doMock('./internal/index.ts', () => ({
    InternalLedgerNamespace: MockInternalLedgerNamespace,
}))

const { LedgerNamespace } = await import('./namespace.ts')
type LedgerNamespaceType = InstanceType<typeof LedgerNamespace>

describe('Ledger Namespace', () => {
    let ledger: LedgerNamespaceType

    beforeEach(() => {
        vi.spyOn(crypto, 'randomUUID').mockReturnValue(
            'uuid' as ReturnType<typeof crypto.randomUUID>
        )

        ledger = new LedgerNamespace(ctx)
    })

    it('should expose correct interface', () => {
        expect(ledger.dar).toBeInstanceOf(MockDarNamespace)
        expect(ledger.internal).toBeInstanceOf(MockInternalLedgerNamespace)
        expect(ledger.acsReader).toBeInstanceOf(MockACSReader)
    })

    it('should call for correct endpoint when retrieving the ledger end offset', async () => {
        ledgerProvider.request.mockResolvedValueOnce({
            offset: 150,
        })

        const result = await ledger.ledgerEnd()

        expect(ledgerProvider.request).toHaveBeenCalledExactlyOnceWith({
            method: 'ledgerApi',
            params: {
                resource: '/v2/state/ledger-end',
                requestMethod: 'get',
            },
        })
        expect(result).toBe(150)
    })

    it('should successfully create a prepared transaction instance', () => {
        const preparedTransaction = ledger.prepare({
            partyId: 'partyId',
            commands: [],
        })

        expect(preparedTransaction).toBeInstanceOf(MockPreparedTransaction)
    })

    it('should produce a signed transaction based on external offline signature', () => {
        const preparedSubmission: LedgerCommonSchemas['JsPrepareSubmissionResponse'] =
            defaultSignedTransactionResponse

        const result = ledger.fromSignature(
            preparedSubmission,
            defaultSignature
        )

        expect(result).toBeInstanceOf(SignedTransaction)
        expect(result.publicKey).toBe(undefined)
    })

    it('should keep the public key of an external offline signature', async () => {
        const { publicKey } = await signingScheme('ml-dsa-65').createKeyPair()

        const result = ledger.fromSignature(
            defaultSignedTransactionResponse,
            defaultSignature,
            publicKey
        )

        expect(result.publicKey).toBe(publicKey)
    })

    it('should execute interactive submission flow', async () => {
        const expectedResult: LedgerCommonSchemas['ExecuteSubmissionAndWaitResponse'] =
            { updateId: 'updateId', completionOffset: 90 }
        ledgerProvider.request.mockResolvedValueOnce(expectedResult)

        const signedTransaction = new MockSignedTransaction(ctx)

        const result = await ledger.execute(signedTransaction, {
            partyId: 'party::123',
        })

        const bodyRequest = {
            userId: ctx.userId,
            preparedTransaction:
                defaultSignedTransactionResponse.preparedTransaction,
            hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V2',
            submissionId: 'uuid',
            deduplicationPeriod: {
                Empty: {},
            },
            partySignatures: {
                signatures: [
                    {
                        party: 'party::123',
                        signatures: [
                            {
                                signature: defaultSignature,
                                signedBy: '123',
                                format: 'SIGNATURE_FORMAT_CONCAT',
                                signingAlgorithmSpec:
                                    'SIGNING_ALGORITHM_SPEC_ED25519',
                            },
                        ],
                    },
                ],
            },
        }

        expect(ledgerProvider.request).toHaveBeenCalledExactlyOnceWith({
            method: 'ledgerApi',
            params: {
                resource: '/v2/interactive-submission/executeAndWait',
                body: bodyRequest,
                requestMethod: 'post',
            },
        })

        expect(result).toEqual(expectedResult)
    })

    it.each([
        {
            algorithm: 'ed25519',
            publicKey: async () => createKeyPair().publicKey,
            signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ED25519',
        },
        {
            algorithm: 'ml-dsa-65',
            publicKey: async () =>
                (await signingScheme('ml-dsa-65').createKeyPair()).publicKey,
            signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ML_DSA_65',
        },
    ])(
        'should execute with signing algo of $algorithm public key',
        async ({ publicKey, signingAlgorithmSpec }) => {
            ledgerProvider.request.mockResolvedValueOnce({
                updateId: 'updateId',
                completionOffset: 90,
            })

            await ledger.execute(
                new MockSignedTransaction(ctx, await publicKey()),
                { partyId: 'party::123' }
            )

            expect(
                ledgerProvider.request.mock.lastCall?.[0].params.body
                    .partySignatures.signatures[0].signatures[0]
            ).toEqual({
                signature: defaultSignature,
                signedBy: '123',
                format: 'SIGNATURE_FORMAT_CONCAT',
                signingAlgorithmSpec,
            })
        }
    )
})
