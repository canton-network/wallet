// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { matchesUtilityPreapproval } from './utility-preapproval.ts'

describe('matchesUtilityPreapproval', () => {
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
})
