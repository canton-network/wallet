// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { LedgerCommonSchemas } from '@canton-network/core-ledger-client-types'
import {
    createKeyPair,
    fingerprint,
    signingScheme,
    type PublicKey,
} from '@canton-network/core-signing-scheme'
import { bytesToBase64 } from '@canton-network/core-types'
import { describe, it, expect, beforeEach, vi } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import type { SDKContext } from '../../sdk.ts'
import { SignedTransaction } from '../transactions/signed.ts'

const defaultSignedTransactionResponse = {
    preparedTransaction: 'txn',
    preparedTransactionHash: 'hash',
    hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V2' as const,
}

/** A base64 signature of `length` bytes: 64 for Ed25519, 3309 for ML-DSA-65. */
const signatureOfLength = (length: number) =>
    bytesToBase64(new Uint8Array(length).fill(1))

const defaultSignature = signatureOfLength(64)

const { ctx, ledgerProvider } = mock

class MockACSReader {
    raw = {
        read: vi.fn(),
    }
}

class MockSignedTransaction extends SignedTransaction {
    constructor(
        ctx: SDKContext,
        private readonly mockSignature: string = defaultSignature,
        publicKey?: PublicKey
    ) {
        super(
            ctx,
            Promise.resolve({
                response: defaultSignedTransactionResponse,
                signature: mockSignature,
                ...(publicKey && { publicKey }),
            }),
            undefined
        )
    }
    response = vi.fn().mockResolvedValue(defaultSignedTransactionResponse)
    signature = vi.fn(() => Promise.resolve(this.mockSignature))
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

    it('should produce a signed transaction based on external offline signature', async () => {
        const { publicKey } = createKeyPair()
        const preparedSubmission: LedgerCommonSchemas['JsPrepareSubmissionResponse'] =
            defaultSignedTransactionResponse

        const result = ledger.fromSignature(
            preparedSubmission,
            defaultSignature,
            publicKey
        )

        expect(result).toBeInstanceOf(SignedTransaction)
        expect(await result.publicKey()).toBe(publicKey)
    })

    it('should still produce a signed transaction without the public key (deprecated)', async () => {
        // oxlint-disable-next-line typescript/no-deprecated
        const result = ledger.fromSignature(
            defaultSignedTransactionResponse,
            defaultSignature
        )

        expect(result).toBeInstanceOf(SignedTransaction)
        expect(await result.publicKey()).toBe(undefined)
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

    const keyPairOf = {
        ed25519: async () => signingScheme('ed25519').createKeyPair(),
        'ml-dsa-65': async () => signingScheme('ml-dsa-65').createKeyPair(),
    }

    it.each([
        {
            algorithm: 'ed25519' as const,
            length: 64,
            signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ED25519',
        },
        {
            algorithm: 'ml-dsa-65' as const,
            length: 3309,
            signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_ML_DSA_65',
        },
    ])(
        "should execute with the signing algorithm of the signer's $algorithm public key",
        async ({ algorithm, length, signingAlgorithmSpec }) => {
            ledgerProvider.request.mockResolvedValueOnce({
                updateId: 'updateId',
                completionOffset: 90,
            })
            vi.mocked(ctx.logger.warn).mockClear()
            const { publicKey } = await keyPairOf[algorithm]()
            const partyFingerprint = await fingerprint(publicKey)
            const signature = signatureOfLength(length)

            await ledger.execute(
                new MockSignedTransaction(ctx, signature, publicKey),
                { partyId: `party::${partyFingerprint}` }
            )

            expect(
                ledgerProvider.request.mock.lastCall?.[0].params.body
                    .partySignatures.signatures[0].signatures[0]
            ).toEqual({
                signature,
                signedBy: partyFingerprint,
                format: 'SIGNATURE_FORMAT_CONCAT',
                signingAlgorithmSpec,
            })
            expect(ctx.logger.warn).not.toHaveBeenCalled()
        }
    )

    it.each([
        { algorithm: 'ed25519' as const, length: 3309 },
        { algorithm: 'ml-dsa-65' as const, length: 64 },
    ])(
        'should reject a signature not of the $algorithm public key before submitting',
        async ({ algorithm, length }) => {
            ledgerProvider.request.mockClear()
            const { publicKey } = await keyPairOf[algorithm]()

            await expect(
                ledger.execute(
                    new MockSignedTransaction(
                        ctx,
                        signatureOfLength(length),
                        publicKey
                    ),
                    { partyId: `party::${await fingerprint(publicKey)}` }
                )
            ).rejects.toThrow(`but the public key is a ${algorithm} key`)
            expect(ledgerProvider.request).not.toHaveBeenCalled()
        }
    )

    it('should tell the algorithm from the signature length without a public key (deprecated fromSignature)', async () => {
        ledgerProvider.request.mockResolvedValueOnce({
            updateId: 'updateId',
            completionOffset: 90,
        })
        const signature = signatureOfLength(3309)

        await ledger.execute(new MockSignedTransaction(ctx, signature), {
            partyId: 'party::123',
        })

        expect(
            ledgerProvider.request.mock.lastCall?.[0].params.body
                .partySignatures.signatures[0].signatures[0]
                .signingAlgorithmSpec
        ).toBe('SIGNING_ALGORITHM_SPEC_ML_DSA_65')
    })

    it('should execute an ECDSA P-256 signature as DER with EC_DSA_SHA_256', async () => {
        ledgerProvider.request.mockResolvedValueOnce({
            updateId: 'updateId',
            completionOffset: 90,
        })
        const scheme = signingScheme('ecdsa-p256')
        const { publicKey, privateKey } = await scheme.createKeyPair()
        const partyFingerprint = await fingerprint(publicKey)
        const signature = await scheme.signTransactionHash(
            'EiAbC9+Qc4sRfwZLpRB7+ZtCgLHYiIhiENMoM6DsFhcFHQ==',
            privateKey
        )

        await ledger.execute(
            new MockSignedTransaction(ctx, signature, publicKey),
            { partyId: `party::${partyFingerprint}` }
        )

        expect(
            ledgerProvider.request.mock.lastCall?.[0].params.body
                .partySignatures.signatures[0].signatures[0]
        ).toEqual({
            signature,
            signedBy: partyFingerprint,
            format: 'SIGNATURE_FORMAT_DER',
            signingAlgorithmSpec: 'SIGNING_ALGORITHM_SPEC_EC_DSA_SHA_256',
        })
    })

    it('should reject an ECDSA signature without its public key before submitting', async () => {
        ledgerProvider.request.mockClear()
        const { privateKey } = await signingScheme('ecdsa-p256').createKeyPair()
        const signature = await signingScheme('ecdsa-p256').signTransactionHash(
            'EiAbC9+Qc4sRfwZLpRB7+ZtCgLHYiIhiENMoM6DsFhcFHQ==',
            privateKey
        )

        await expect(
            ledger.execute(new MockSignedTransaction(ctx, signature), {
                partyId: 'party::123',
            })
        ).rejects.toThrow(
            'an ECDSA signature needs the public key that signed it'
        )
        expect(ledgerProvider.request).not.toHaveBeenCalled()
    })

    it('should reject a signature of no supported signing algorithm before submitting', async () => {
        ledgerProvider.request.mockClear()

        await expect(
            ledger.execute(
                new MockSignedTransaction(ctx, signatureOfLength(65)),
                { partyId: 'party::123' }
            )
        ).rejects.toThrow(
            'A signature of 65 bytes is not a signature of a supported signing algorithm'
        )
        expect(ledgerProvider.request).not.toHaveBeenCalled()
    })
})
