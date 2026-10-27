// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { TokenStandardService } from '@canton-network/core-token-standard-service'
import { describe, it, vi, beforeEach, expect } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import { ParsedURL } from '../utils/url.ts'
import {
    TrafficAccountNamespace,
    type TrafficPurchaseContext,
} from './namespace.ts'
import type { PurchaseTrafficParams } from './types.ts'

/**
 * Simple test inserted only to get some coverage for the traffic namespace.
 *
 */
describe('TrafficAccountNamespace', () => {
    let namespace: TrafficAccountNamespace

    const emptyTokenStandardService = () =>
        new TokenStandardService(
            mock.ctx.ledgerProvider,
            {
                getAccessToken: vi.fn().mockResolvedValue('test-token'),
                getAuthContext: vi.fn().mockResolvedValue(''),
            },
            false
        )

    beforeEach(() => {
        vi.clearAllMocks()
        namespace = new TrafficAccountNamespace({
            ...mock.ctx,
            tokenStandardService: emptyTokenStandardService(),
            registryUrls: [],
            paymasterAuth: {} as any,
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
    })

    describe('purchaseTraffic', () => {
        // A registry stub that answers just enough for the purchase path: it
        // lists one asset, hands back a holding to spend, and settles the
        // payment as a one-step transfer.
        const purchaseCtx = (): TrafficPurchaseContext => {
            const tokenStandardService = {
                registriesToAssets: vi.fn().mockResolvedValue([
                    {
                        id: 'Amulet',
                        admin: 'dso::1',
                        registryUrl: 'http://example.com',
                    },
                ]),
                core: {
                    getInputHoldingsCids: vi
                        .fn()
                        .mockResolvedValue(['holding-1']),
                },
                transfer: {
                    fetchTransferFactoryChoiceContext: vi
                        .fn()
                        .mockResolvedValue({
                            factoryId: 'factory-1',
                            transferKind: 'transfer',
                            choiceContext: {
                                choiceContextData: { values: { k: 'v' } },
                                disclosedContracts: [],
                            },
                        }),
                },
            } as unknown as TokenStandardService
            return {
                ...mock.ctx,
                tokenStandardService,
                registryUrls: [new ParsedURL(mock.ctx, 'http://example.com')],
            }
        }

        // Without trafficAmount/conversionRate, i.e. "spend the holdings in full".
        const spendAllParams: PurchaseTrafficParams = {
            purchaser: 'buyer::1',
            trafficPurchaserCid: 'tp-cid',
            conversionRateCid: 'cr-cid',
            paymasterReceiver: 'pm::1',
            instrumentId: 'Amulet',
            registryUrl: 'http://example.com',
            targetAccount: 'buyer::1',
        }

        const params: PurchaseTrafficParams = {
            ...spendAllParams,
            trafficAmount: '1048576',
            conversionRate: '1048576',
        }

        it('builds the PurchaseCredits exercise command', async () => {
            const extended = new TrafficAccountNamespace(purchaseCtx())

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

            const extended = new TrafficAccountNamespace(ctx)

            const [command] = await extended.purchaseTraffic(spendAllParams)

            expect(command.ExerciseCommand.choiceArgument).toEqual(
                expect.objectContaining({
                    // null tells the choice to spend the holdings in full.
                    requestedTrafficAmount: null,
                })
            )
        })
    })

    describe('setup', () => {
        it('throws an unsupported error', async () => {
            await namespace.setup()

            expect(mock.ctx.error.throw).toHaveBeenCalledWith({
                message: 'traffic.setup is not implemented yet',
                type: 'SDKOperationUnsupported',
            })
        })
    })
})
