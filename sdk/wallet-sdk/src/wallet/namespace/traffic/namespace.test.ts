// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { TokenStandardService } from '@canton-network/core-token-standard-service'
import { describe, it, vi, beforeEach, expect } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import { SDKErrorHandler } from '../../error/handler.ts'
import type { TrafficPurchaseContext } from './namespace.ts'
import { TrafficAccountNamespace } from './namespace.ts'
import type { PurchaseTrafficParams } from './types.ts'

/**
 * Simple test inserted only to get some coverage for the traffic namespace.
 *
 */
describe('TrafficAccountNamespace', () => {
    let namespace: TrafficAccountNamespace
    const asset = {
        id: 'Amulet',
        displayName: 'Amulet',
        symbol: 'AMULET',
        admin: 'dso::1',
        registryUrl: new URL('http://example.com'),
        capabilities: mock.capabilities,
        decimals: 10,
        paused: false,
    }

    const emptyAccessTokenProvider = () => ({
        getAccessToken: vi.fn(),
        getAuthContext: vi.fn(),
    })

    const emptyTokenStandardService = () =>
        new TokenStandardService(
            mock.ctx.ledgerProvider,
            emptyAccessTokenProvider(),
            false
        )

    beforeEach(() => {
        vi.clearAllMocks()
        namespace = new TrafficAccountNamespace({
            ...mock.ctx,
            tokenStandardService: emptyTokenStandardService(),
            registryUrls: [],
            paymasterAuth: emptyAccessTokenProvider(),
        })
    })

    describe('getTraffic', () => {
        it('requests the traffic account for the given id', async () => {
            const account = { accountId: 'acc-1', balance: 42 }
            mock.ledgerProvider.request.mockResolvedValueOnce(account)

            const result = await namespace.getTraffic('acc-1')

            expect(mock.ledgerProvider.request).toHaveBeenCalledWith({
                method: 'ledgerApi',
                params: {
                    resource: '/v2/traffic/accounts/{account-id}',
                    requestMethod: 'get',
                    path: { 'account-id': 'acc-1' },
                },
            })
            expect(result).toBe(account)
        })
    })

    describe('topUpTraffic', () => {
        it('posts the balance delta and returns the response', async () => {
            const updated = { accountId: 'acc-1', balance: 100 }
            mock.ledgerProvider.request.mockResolvedValueOnce({
                response: updated,
            })

            const result = await namespace.topUpTraffic({
                accountId: 'acc-1',
                balanceDelta: 50,
                deduplicationId: 'dedup-1',
            })

            expect(mock.ledgerProvider.request).toHaveBeenCalledWith({
                method: 'ledgerApi',
                params: {
                    resource: '/v2/traffic/accounts',
                    requestMethod: 'post',
                    body: {
                        accountId: 'acc-1',
                        balanceDelta: 50,
                        deduplicationId: 'dedup-1',
                    },
                },
            })
            expect(result).toBe(updated)
        })

        it('generates a deduplicationId when none is provided', async () => {
            const generated = '00000000-0000--0000-0000-000000000004'
            const randomUUID = vi
                .spyOn(crypto, 'randomUUID')
                .mockReturnValue(generated)
            mock.ledgerProvider.request.mockResolvedValueOnce({ response: {} })

            await namespace.topUpTraffic({
                accountId: 'acc-1',
                balanceDelta: 10,
            })

            expect(randomUUID).toHaveBeenCalled()
            expect(mock.ledgerProvider.request).toHaveBeenCalledWith(
                expect.objectContaining({
                    params: expect.objectContaining({
                        body: expect.objectContaining({
                            deduplicationId: generated,
                        }),
                    }),
                })
            )
        })

        describe('input and response guards', () => {
            const strict = () =>
                new TrafficAccountNamespace({
                    ...mock.ctx,
                    error: new SDKErrorHandler(mock.mockLogger),
                    tokenStandardService: emptyTokenStandardService(),
                    registryUrls: [],
                    paymasterAuth: emptyAccessTokenProvider(),
                })

            it.each([NaN, Infinity, -Infinity])(
                'rejects a non-finite balanceDelta %s without calling the ledger',
                async (balanceDelta) => {
                    await expect(
                        strict().topUpTraffic({
                            accountId: 'acc-1',
                            balanceDelta,
                        })
                    ).rejects.toThrow(
                        expect.objectContaining({
                            message: `topUpTraffic needs a finite balanceDelta, got ${balanceDelta}`,
                            context: expect.objectContaining({
                                type: 'BadRequest',
                            }),
                        })
                    )
                    expect(mock.ledgerProvider.request).not.toHaveBeenCalled()
                }
            )

            it.each([
                ['no result', undefined],
                ['no response', {}],
                ['a null response', { response: null }],
            ])('rejects when the ledger returns %s', async (_, result) => {
                mock.ledgerProvider.request.mockResolvedValueOnce(result)

                await expect(
                    strict().topUpTraffic({
                        accountId: 'acc-1',
                        balanceDelta: 10,
                        deduplicationId: 'dedup-1',
                    })
                ).rejects.toThrow(
                    expect.objectContaining({
                        message:
                            'Participant returned no account state for traffic account acc-1 (delta 10, deduplication id dedup-1)',
                        context: expect.objectContaining({
                            type: 'Unexpected',
                        }),
                    })
                )
            })
        })
    })

    describe('purchaseTraffic', () => {
        // A registry stub that answers just enough for the purchase path: it
        // lists one asset, hands back a holding to spend, and settles the
        // payment as a one-step transfer.
        const purchaseCtx = () => {
            const tokenStandardService = emptyTokenStandardService()
            vi.spyOn(
                tokenStandardService,
                'registriesToAssets'
            ).mockResolvedValue([asset])
            vi.spyOn(
                tokenStandardService.core,
                'getInputHoldingsCids'
            ).mockResolvedValue(['holding-1'])
            vi.spyOn(
                tokenStandardService.transfer,
                'fetchTransferFactoryChoiceContext'
            ).mockResolvedValue({
                factoryId: 'factory-1',
                transferKind: 'direct',
                choiceContext: {
                    choiceContextData: {},
                    disclosedContracts: [],
                },
            })
            return {
                tokenStandardService,
                registryUrls: ['http://example.com'],
            }
        }

        const params = {
            purchaser: 'buyer::1',
            trafficPurchaserCid: 'tp-cid',
            conversionRateCid: 'cr-cid',
            paymasterReceiver: 'pm::1',
            instrumentId: 'Amulet',
            registryUrl: 'http://example.com',
            targetAccount: 'buyer::1',
            trafficAmount: '1048576',
            conversionRate: '1048576',
        } satisfies PurchaseTrafficParams

        it('builds the PurchaseCredits exercise command', async () => {
            const extended = new TrafficAccountNamespace({
                ...mock.ctx,
                ...purchaseCtx(),
                paymasterAuth: emptyAccessTokenProvider(),
            })

            const [command, disclosed] = await extended.purchaseTraffic(params)

            expect(command.ExerciseCommand.choice).toBe(
                'TrafficPurchaser_PurchaseCredits'
            )
            expect(command.ExerciseCommand.contractId).toBe('tp-cid')
            expect(command.ExerciseCommand.choiceArgument).toEqual(
                expect.objectContaining({
                    purchaser: 'buyer::1',
                    requestedTrafficAmount: '1048576',
                    transferFactoryCid: 'factory-1',
                })
            )
            expect(Array.isArray(disclosed)).toBe(true)
        })

        it('spends the offered holdings in full when no trafficAmount is given', async () => {
            // No trafficAmount means the model spends the holdings whole, so the
            // namespace reads them for their amounts via the token-standard
            // service rather than pricing a figure.
            vi.spyOn(TokenStandardService, 'isHoldingLocked').mockReturnValue(
                false
            )
            const ctx = purchaseCtx()
            vi.spyOn(
                ctx.tokenStandardService,
                'listContractsByInterface'
            ).mockResolvedValue([
                {
                    contractId: 'holding-1',
                    interfaceViewValue: {
                        amount: '5',
                        instrumentId: { id: 'Amulet', admin: 'dso::1' },
                    },
                    activeContract: {
                        createdEvent: {
                            contractId: 'holding-1',
                            templateId: 'template',
                            offset: 1,
                            nodeId: 0,
                            createArgument: undefined,
                            witnessParties: ['buyer::1'],
                            signatories: ['buyer::1'],
                            createdAt: '2026-01-01T00:00:00Z',
                            packageName: 'package',
                            representativePackageId: 'package-id',
                            acsDelta: true,
                        },
                        synchronizerId: 'synchronizer',
                        reassignmentCounter: 0,
                    },
                },
            ])

            const extended = new TrafficAccountNamespace({
                ...mock.ctx,
                ...ctx,
                paymasterAuth: emptyAccessTokenProvider(),
            })

            // Drop the amount fields so the "spend in full" branch is taken.
            const {
                trafficAmount: _trafficAmount,
                conversionRate: _rate,
                ...rest
            } = params
            const [command] = await extended.purchaseTraffic(rest)

            expect(command.ExerciseCommand.choiceArgument).toEqual(
                expect.objectContaining({
                    // null tells the choice to spend the holdings in full.
                    requestedTrafficAmount: null,
                })
            )
        })
    })

    describe('purchaseTraffic error branches', () => {
        const purchaseCtx = () => {
            const tokenStandardService = emptyTokenStandardService()
            vi.spyOn(
                tokenStandardService,
                'registriesToAssets'
            ).mockResolvedValue([asset])
            vi.spyOn(
                tokenStandardService.core,
                'getInputHoldingsCids'
            ).mockResolvedValue(['holding-1'])
            vi.spyOn(
                tokenStandardService.transfer,
                'fetchTransferFactoryChoiceContext'
            ).mockResolvedValue({
                factoryId: 'factory-1',
                transferKind: 'direct',
                choiceContext: {
                    choiceContextData: {},
                    disclosedContracts: [],
                },
            })
            vi.spyOn(
                tokenStandardService,
                'listContractsByInterface'
            ).mockResolvedValue([])
            return {
                tokenStandardService,
                registryUrls: [new URL('http://example.com')],
            }
        }

        const params = {
            purchaser: 'buyer::1',
            trafficPurchaserCid: 'tp-cid',
            conversionRateCid: 'cr-cid',
            paymasterReceiver: 'pm::1',
            instrumentId: 'Amulet',
            registryUrl: 'http://example.com',
            targetAccount: 'buyer::1',
        } satisfies PurchaseTrafficParams

        const build = (ctxOverrides: Partial<TrafficPurchaseContext> = {}) =>
            new TrafficAccountNamespace({
                ...mock.ctx,
                error: new SDKErrorHandler(mock.mockLogger),
                ...purchaseCtx(),
                paymasterAuth: emptyAccessTokenProvider(),
                ...ctxOverrides,
            })

        it('rejects a fractional traffic amount', async () => {
            const extended = build()

            await expect(
                extended.purchaseTraffic({
                    ...params,
                    trafficAmount: '1048576.5',
                    conversionRate: '1048576',
                })
            ).rejects.toThrow('not a whole number of bytes')
        })

        it('rejects when the buyer owns no spendable holdings', async () => {
            vi.spyOn(TokenStandardService, 'isHoldingLocked').mockReturnValue(
                false
            )
            const ctx = purchaseCtx()
            ctx.tokenStandardService.listContractsByInterface = vi
                .fn()
                .mockResolvedValue([])
            const extended = build(ctx)

            await expect(extended.purchaseTraffic(params)).rejects.toThrow(
                'owns no spendable'
            )
        })

        it('rejects when no named holding contracts are spendable', async () => {
            vi.spyOn(TokenStandardService, 'isHoldingLocked').mockReturnValue(
                false
            )
            const ctx = purchaseCtx()
            ctx.tokenStandardService.listContractsByInterface = vi
                .fn()
                .mockResolvedValue([
                    {
                        contractId: 'holding-1',
                        interfaceViewValue: {
                            amount: '5',
                            instrumentId: { id: 'Amulet', admin: 'dso::1' },
                        },
                    },
                ])
            const extended = build(ctx)

            await expect(
                extended.purchaseTraffic({
                    ...params,
                    inputUtxos: ['other-holding'],
                })
            ).rejects.toThrow('None of the holdings named in inputUtxos')
        })

        it('rejects when the registry would settle the payment as an offer', async () => {
            const ctx = purchaseCtx()
            ctx.tokenStandardService.transfer.fetchTransferFactoryChoiceContext =
                vi.fn().mockResolvedValue({
                    factoryId: 'factory-1',
                    transferKind: 'offer',
                    choiceContext: {
                        choiceContextData: { values: {} },
                        disclosedContracts: [],
                    },
                })
            const extended = build(ctx)

            await expect(
                extended.purchaseTraffic({
                    ...params,
                    trafficAmount: '1048576',
                    conversionRate: '1048576',
                })
            ).rejects.toThrow('rather than a transfer')
        })
    })
})
