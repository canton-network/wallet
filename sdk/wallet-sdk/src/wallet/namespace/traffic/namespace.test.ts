// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, vi, beforeEach, expect } from 'vitest'

import * as mock from '../../__tests__/mocks.ts'
import { SDKErrorHandler } from '../../error/handler.ts'
import { TrafficAccountNamespace } from './namespace.ts'

/**
 * Simple test inserted only to get some coverage for the traffic namespace.
 *
 */
describe('TrafficAccountNamespace', () => {
    let namespace: TrafficAccountNamespace

    beforeEach(() => {
        vi.clearAllMocks()
        namespace = new TrafficAccountNamespace(mock.ctx)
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

        describe('input and response guards', () => {
            // A real error handler, so a refusal stops the call.
            const strict = () =>
                new TrafficAccountNamespace({
                    ...mock.ctx,
                    error: new SDKErrorHandler(mock.mockLogger),
                })

            it.each([NaN, Infinity, -Infinity])(
                'rejects a non-finite balanceDelta %s without calling the ledger',
                async (balanceDelta) => {
                    await expect(
                        strict().topUpTraffic({
                            accountId: 'acc-1',
                            balanceDelta,
                            deduplicationId: 'dedup-1',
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
})
