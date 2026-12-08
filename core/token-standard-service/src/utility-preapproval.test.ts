// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest'

import {
    matchesUtilityPreapproval,
    readUtilityPreapprovals,
} from './utility-preapproval.ts'

describe('utility preapprovals', () => {
    const args = {
        receiver: 'alice::1220',
        operator: 'operator::1220',
        instrumentAdmin: 'admin::1220',
        instrumentId: 'GLD',
    }
    const preapproval = (instrumentAllowances: { id: string }[]) => ({
        receiver: args.receiver,
        operator: args.operator,
        instrumentAdmin: args.instrumentAdmin,
        instrumentAllowances,
    })

    it('treats an empty allowance list as every instrument of the admin', () => {
        expect(matchesUtilityPreapproval(preapproval([]), args)).toBe(true)
        expect(
            matchesUtilityPreapproval(preapproval([{ id: 'SLV' }]), args)
        ).toBe(false)
        expect(
            matchesUtilityPreapproval(preapproval([]), {
                ...args,
                instrumentAdmin: 'other::1220',
            })
        ).toBe(false)
    })

    it('shares reads across a registry and isolates a registry that cannot identify its operator', async () => {
        const contract = {
            contractId: 'approval',
            templateId: 'template',
            synchronizerId: 'sync::1220',
            payload: preapproval([{ id: args.instrumentId }]),
        }
        const list = vi.fn().mockResolvedValue([contract])
        const operatorError = new Error('registry unavailable')
        const operator = vi.fn((url: string) =>
            new URL(url).hostname === 'available.example'
                ? Promise.resolve(args.operator)
                : Promise.reject(operatorError)
        )
        const row = {
            registryUrl: 'https://available.example/registry',
            instrumentAdmin: args.instrumentAdmin,
            instrumentId: args.instrumentId,
        }

        const reads = await readUtilityPreapprovals(
            args.receiver,
            [
                row,
                { ...row, registryUrl: 'https://unavailable.example' },
                {
                    ...row,
                    registryUrl: 'https://available.example/other',
                    instrumentId: 'SLV',
                },
            ],
            { list, operator }
        )

        expect(reads).toEqual([
            { status: 'fulfilled', value: contract },
            { status: 'rejected', reason: operatorError },
            { status: 'fulfilled', value: null },
        ])
        expect(list).toHaveBeenCalledTimes(1)
        expect(operator.mock.calls).toEqual([
            [row.registryUrl],
            ['https://unavailable.example'],
        ])
    })
})
