// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'

import { TrafficScan, type TrafficScanOptions } from './traffic-scan.ts'

// The generated bindings are nested CommonJS packages vitest cannot load.
vi.mock(
    '@daml.js/canton-api-traffic-credit-v1-1.0.0/lib/Canton/Api/Traffic/CreditV1/module.js',
    () => ({
        TrafficCreditReporter: {
            templateId:
                '#canton-api-traffic-credit-v1:Canton.Api.Traffic.CreditV1:TrafficCreditReporter',
        },
    })
)

const paymaster = 'paymaster::1220'
const reporterInterfaceId =
    'abc123:Canton.Api.Traffic.CreditV1:TrafficCreditReporter'
const IDLE_POLL_MS = 5

type ExerciseOverrides = {
    actingParties?: string[]
    choice?: string
    interfaceId?: string
    choiceArgument?: unknown
}

function publishCredit(offset: number, overrides: ExerciseOverrides = {}) {
    return {
        ExercisedEvent: {
            offset,
            nodeId: 2,
            contractId: 'purchaser-cid',
            templateId: 'def456:Tea.TrafficPurchase:TrafficPurchaser',
            interfaceId: reporterInterfaceId,
            choice: 'TrafficCreditReporter_PublishCredit',
            choiceArgument: { accountId: 'account-1', trafficAmount: '100' },
            actingParties: [paymaster],
            ...overrides,
        },
    }
}

function transaction(offset: number, events: unknown[]) {
    return { update: { Transaction: { value: { offset, events } } } }
}

function checkpoint(offset: number) {
    return { update: { OffsetCheckpoint: { value: { offset } } } }
}

/** Serves `pages` from `/v2/updates` in order, then idles. */
function fakeLedger(pages: unknown[][], ledgerEnd = 7) {
    const request = vi
        .fn()
        .mockImplementation(async (args: { params: { resource: string } }) => {
            if (args.params.resource === '/v2/state/ledger-end') {
                return { offset: ledgerEnd }
            }
            const page = pages.shift()
            if (page !== undefined) return page
            await new Promise((resolve) => setTimeout(resolve, IDLE_POLL_MS))
            return []
        })
    return { request }
}

function updatesRequests(ledger: ReturnType<typeof fakeLedger>) {
    return ledger.request.mock.calls
        .map(([args]) => args.params)
        .filter((params) => params.resource === '/v2/updates')
}

const running: TrafficScan[] = []
afterEach(async () => {
    await Promise.all(running.splice(0).map((scan) => scan.stop()))
})

async function startScan(
    ledger: ReturnType<typeof fakeLedger>,
    overrides: Partial<TrafficScanOptions> = {}
) {
    const topUpTraffic = vi.fn().mockResolvedValue({ balance: 1_100 })
    const onOffset = vi.fn()
    const scan = await TrafficScan.start({
        ledger,
        traffic: { topUpTraffic },
        paymaster,
        onOffset,
        ...overrides,
    })
    running.push(scan)
    return { scan, topUpTraffic, onOffset }
}

describe('TrafficScan', () => {
    it('credits a publish-credit exercise the paymaster acted on', async () => {
        const ledger = fakeLedger([[transaction(10, [publishCredit(10)])]])
        const onCredit = vi.fn()
        const { scan, topUpTraffic, onOffset } = await startScan(ledger, {
            onCredit,
        })

        const credit = await scan.waitForCredit('account-1', 1_000)

        expect(credit).toEqual({
            accountId: 'account-1',
            balanceDelta: 100,
            balance: 1_100,
            deduplicationId: '10:2',
        })
        expect(topUpTraffic).toHaveBeenCalledExactlyOnceWith({
            accountId: 'account-1',
            balanceDelta: 100,
            deduplicationId: '10:2',
        })
        expect(onCredit).toHaveBeenCalledWith(credit)
        await vi.waitFor(() => expect(onOffset).toHaveBeenCalledWith(10))
    })

    it('starts after the ledger end unless given an offset', async () => {
        const fromEnd = fakeLedger([], 7)
        await startScan(fromEnd)
        const resumed = fakeLedger([], 7)
        await startScan(resumed, { beginExclusive: 3 })

        await vi.waitFor(() => {
            expect(updatesRequests(fromEnd)[0]?.body.beginExclusive).toBe(7)
            expect(updatesRequests(resumed)[0]?.body.beginExclusive).toBe(3)
        })
        expect(
            resumed.request.mock.calls.some(
                ([args]) => args.params.resource === '/v2/state/ledger-end'
            )
        ).toBe(false)
    })

    it('ignores an exercise the paymaster only witnessed', async () => {
        const ledger = fakeLedger([
            [
                transaction(10, [
                    publishCredit(10, { actingParties: ['attacker::1220'] }),
                ]),
            ],
        ])
        const { scan, topUpTraffic, onOffset } = await startScan(ledger)

        await vi.waitFor(() => expect(onOffset).toHaveBeenCalledWith(10))

        expect(topUpTraffic).not.toHaveBeenCalled()
        expect(scan.currentOffset).toBe(10)
    })

    it.each([
        ['another choice', { choice: 'Other_Choice' }],
        [
            'another interface',
            { interfaceId: 'abc123:Other.Module:TrafficCreditReporter' },
        ],
    ])('ignores %s', async (_label, overrides) => {
        const ledger = fakeLedger([
            [transaction(10, [publishCredit(10, overrides)])],
        ])
        const { topUpTraffic, onOffset } = await startScan(ledger)

        await vi.waitFor(() => expect(onOffset).toHaveBeenCalledWith(10))

        expect(topUpTraffic).not.toHaveBeenCalled()
    })

    it('advances past updates that are not transactions', async () => {
        const ledger = fakeLedger([[checkpoint(12)]])
        const { onOffset } = await startScan(ledger)

        await vi.waitFor(() => expect(onOffset).toHaveBeenCalledWith(12))
        await vi.waitFor(() =>
            expect(updatesRequests(ledger).at(-1)?.body.beginExclusive).toBe(12)
        )
    })

    it('stops without advancing past an update it failed to apply', async () => {
        const ledger = fakeLedger([
            [checkpoint(9), transaction(10, [publishCredit(10)])],
        ])
        const failure = new Error('participant unavailable')
        const { scan, onOffset } = await startScan(ledger, {
            traffic: { topUpTraffic: vi.fn().mockRejectedValue(failure) },
        })

        await expect(scan.finished).rejects.toBe(failure)

        expect(onOffset).toHaveBeenCalledExactlyOnceWith(9)
        expect(scan.currentOffset).toBe(9)
        await expect(scan.waitForCredit('account-1')).rejects.toBe(failure)
    })

    it('rejects pending waiters when the scan fails', async () => {
        const failure = new Error('stream broke')
        const ledger = fakeLedger([])
        ledger.request.mockImplementation(
            async (args: { params: { resource: string } }) => {
                if (args.params.resource === '/v2/state/ledger-end') {
                    return { offset: 7 }
                }
                await new Promise((resolve) =>
                    setTimeout(resolve, IDLE_POLL_MS)
                )
                throw failure
            }
        )
        const { scan } = await startScan(ledger)

        await expect(scan.waitForCredit('account-1', 1_000)).rejects.toBe(
            failure
        )
    })

    it.each([
        [
            'a non-numeric amount',
            { accountId: 'account-1', trafficAmount: 'lots' },
        ],
        [
            'a non-positive amount',
            { accountId: 'account-1', trafficAmount: '0' },
        ],
        ['an empty account', { accountId: '', trafficAmount: '100' }],
        ['a missing argument', undefined],
    ])('skips %s and credits what follows', async (_label, choiceArgument) => {
        const ledger = fakeLedger([
            [
                transaction(10, [publishCredit(10, { choiceArgument })]),
                transaction(11, [publishCredit(11)]),
            ],
        ])
        const onSkipped = vi.fn()
        const { scan, topUpTraffic, onOffset } = await startScan(ledger, {
            onSkipped,
        })

        await expect(scan.waitForCredit('account-1', 1_000)).resolves.toEqual(
            expect.objectContaining({ deduplicationId: '11:2' })
        )

        expect(onSkipped).toHaveBeenCalledExactlyOnceWith({
            deduplicationId: '10:2',
            contractId: 'purchaser-cid',
            reason: expect.any(String),
        })
        expect(topUpTraffic).toHaveBeenCalledOnce()
        expect(onOffset).toHaveBeenCalledWith(10)
        expect(onOffset).toHaveBeenCalledWith(11)
    })

    it('times out waiting for a credit that never comes', async () => {
        const { scan } = await startScan(fakeLedger([]))

        await expect(scan.waitForCredit('account-1', 20)).rejects.toThrow(
            /No traffic credit for account account-1 within 20ms/
        )
    })

    it('resolves at once for a credit already applied', async () => {
        const ledger = fakeLedger([[transaction(10, [publishCredit(10)])]])
        const { scan } = await startScan(ledger)
        const first = await scan.waitForCredit('account-1', 1_000)

        await expect(scan.waitForCredit('account-1', 1)).resolves.toBe(first)
    })

    it('resolves stop and finished once stopped', async () => {
        const { scan } = await startScan(fakeLedger([]))

        await scan.stop()

        await expect(scan.finished).resolves.toBeUndefined()
    })
})
