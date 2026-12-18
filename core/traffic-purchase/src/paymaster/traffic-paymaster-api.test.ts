// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    PAYMASTER_API_BASE_PATH,
    TrafficPaymasterApi,
    type PaymasterTrafficSetup,
    type TrafficPaymasterApiOptions,
} from './traffic-paymaster-api.ts'

const paymaster = 'paymaster::1220'
const instrumentId = { admin: 'dso::1220', id: 'Amulet' }
const purchaser = {
    contractId: 'purchaser-cid',
    paymasterReceiver: 'receiver::1220',
}
const rate = {
    contractId: 'rate-cid',
    instrumentId,
    conversionRate: '1048576.0',
}
const emptySetup: PaymasterTrafficSetup = {
    trafficPurchasers: [],
    conversionRates: [],
}

function createdEvent(contractId: string) {
    return {
        created: {
            synchronizerId: 'sync::1220',
            createdEvent: {
                templateId: 'pkg:Tea.TrafficPurchase:Template',
                contractId,
                createdEventBlob: `blob-of-${contractId}`,
            },
        },
    }
}

const running: TrafficPaymasterApi[] = []
afterEach(async () => {
    await Promise.all(running.splice(0).map((api) => api.stop()))
})

async function startApi(
    overrides: Partial<TrafficPaymasterApiOptions> = {},
    setup: PaymasterTrafficSetup = emptySetup
) {
    const onError = vi.fn()
    const ledgerRequest = vi
        .fn()
        .mockImplementation(
            async (args: { params: { body: { contractId: string } } }) =>
                createdEvent(args.params.body.contractId)
        )
    const api = await TrafficPaymasterApi.start({
        traffic: { readTrafficSetup: async () => setup },
        ledger: { request: ledgerRequest },
        paymaster,
        cors: true,
        readTrafficBalance: async () => 123,
        onError,
        ...overrides,
    })
    running.push(api)
    return { api, onError, ledgerRequest }
}

async function get(api: TrafficPaymasterApi, path: string) {
    const response = await fetch(`${api.url}${path}`)
    return { response, body: await response.json() }
}

describe('TrafficPaymasterApi', () => {
    it('serves the traffic purchaser with its disclosure', async () => {
        const { api, ledgerRequest } = await startApi(
            {},
            { ...emptySetup, trafficPurchasers: [purchaser] }
        )

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/traffic-purchaser`
        )

        expect(response.status).toBe(200)
        expect(body).toEqual({
            trafficPurchaserId: 'purchaser-cid',
            paymaster,
            paymasterReceiver: 'receiver::1220',
            disclosedContracts: [
                {
                    templateId: 'pkg:Tea.TrafficPurchase:Template',
                    contractId: 'purchaser-cid',
                    createdEventBlob: 'blob-of-purchaser-cid',
                    synchronizerId: 'sync::1220',
                },
            ],
        })
        expect(ledgerRequest).toHaveBeenCalledWith(
            expect.objectContaining({
                params: expect.objectContaining({
                    resource: '/v2/events/events-by-contract-id',
                }),
            })
        )
    })

    it('serves the conversion rate for an instrument', async () => {
        const { api } = await startApi(
            {},
            {
                ...emptySetup,
                conversionRates: [
                    rate,
                    {
                        ...rate,
                        contractId: 'other-admin',
                        instrumentId: { ...instrumentId, admin: 'other' },
                    },
                ],
            }
        )

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/conversion-rates/Amulet?admin=dso::1220`
        )

        expect(response.status).toBe(200)
        expect(body).toMatchObject({
            conversionRateId: 'rate-cid',
            instrumentId,
            conversionRate: '1048576.0',
        })
        expect(body).not.toHaveProperty('expiresAt')
    })

    it('returns 404 when the paymaster has no matching rate', async () => {
        const { api } = await startApi()

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/conversion-rates/Amulet?admin=dso::1220`
        )

        expect(response.status).toBe(404)
        expect(body).toEqual({
            error: `${paymaster} has no ConversionRate for Amulet/dso::1220`,
        })
    })

    it('hides the detail of a 500 when several rates match', async () => {
        const { api, onError } = await startApi(
            {},
            { ...emptySetup, conversionRates: [rate, rate] }
        )

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/conversion-rates/Amulet?admin=dso::1220`
        )

        expect(response.status).toBe(500)
        expect(body).toEqual({ error: 'Internal Server Error' })
        expect(String(onError.mock.calls[0]?.[1])).toMatch(/has several/)
    })

    it('refuses a disclosure missing fields a submission needs', async () => {
        const { api } = await startApi(
            {
                ledger: {
                    request: vi.fn().mockResolvedValue({
                        created: {
                            createdEvent: { contractId: 'purchaser-cid' },
                        },
                    }),
                },
            },
            { ...emptySetup, trafficPurchasers: [purchaser] }
        )

        const { response } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/traffic-purchaser`
        )

        expect(response.status).toBe(500)
    })

    it('returns traffic balances with CORS headers', async () => {
        const { api } = await startApi()

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/traffic/test-account`
        )

        expect(response.status).toBe(200)
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
        expect(response.headers.get('Content-Type')).toBe('application/json')
        expect(body).toEqual({ balance: 123 })
    })

    it('does not serve balances or CORS unless asked to', async () => {
        const { api } = await startApi({
            cors: false,
            readTrafficBalance: undefined,
        })

        const { response } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/traffic/test-account`
        )

        expect(response.status).toBe(404)
        expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
    })

    it('answers CORS preflight without querying the ledger', async () => {
        const readTrafficBalance = vi.fn()
        const { api } = await startApi({ readTrafficBalance })

        const response = await fetch(
            `${api.url}${PAYMASTER_API_BASE_PATH}/traffic/test-account`,
            { method: 'OPTIONS' }
        )

        expect(response.status).toBe(204)
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
        expect(response.headers.get('Access-Control-Allow-Methods')).toBe(
            'GET, OPTIONS'
        )
        expect(response.headers.get('Access-Control-Allow-Headers')).toBe(
            'Content-Type'
        )
        expect(await response.text()).toBe('')
        expect(readTrafficBalance).not.toHaveBeenCalled()
    })

    it('preserves bad-request messages', async () => {
        const { api } = await startApi()

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/conversion-rates/Amulet`
        )

        expect(response.status).toBe(400)
        expect(body).toEqual({ error: 'admin query param is required' })
    })

    it('reports the raw request target and preserves not-found messages', async () => {
        const { api, onError } = await startApi()
        const target = '/missing/%s/%d/%j'

        const { response, body } = await get(api, target)

        expect(response.status).toBe(404)
        expect(body).toEqual({
            error: `No traffic-purchase endpoint at ${target}`,
        })
        expect(onError).toHaveBeenCalledOnce()
        expect(onError).toHaveBeenCalledWith(target, expect.any(Error))
    })

    it.each([
        [
            'Error',
            new Error(
                'private backend diagnostic\n    at private/internal.ts:42'
            ),
        ],
        ['string', 'private backend diagnostic'],
        ['object', { detail: 'private backend diagnostic' }],
    ])(
        'hides unexpected %s failures but reports them',
        async (_label, failure) => {
            const { api, onError } = await startApi({
                readTrafficBalance: async () => {
                    throw failure
                },
            })
            const target = `${PAYMASTER_API_BASE_PATH}/traffic/test-account`

            const { response, body } = await get(api, target)

            expect(response.status).toBe(500)
            expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
                '*'
            )
            expect(body).toEqual({ error: 'Internal Server Error' })
            expect(onError).toHaveBeenCalledExactlyOnceWith(target, failure)
        }
    )

    it('hides deliberate server-error diagnostics', async () => {
        const { api, onError } = await startApi(
            {},
            {
                ...emptySetup,
                trafficPurchasers: [{ contractId: 'private-contract-id' }],
            }
        )

        const { response, body } = await get(
            api,
            `${PAYMASTER_API_BASE_PATH}/traffic-purchaser`
        )

        expect(response.status).toBe(500)
        expect(body).toEqual({ error: 'Internal Server Error' })
        expect(String(onError.mock.calls[0]?.[1])).toMatch(
            /private-contract-id has no readable receiver/
        )
    })
})
