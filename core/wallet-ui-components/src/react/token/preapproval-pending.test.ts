// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import type { PreapprovalStatus } from './amulet-client.ts'
import {
    createPreapprovalPending,
    inMemoryPendingToggleStore,
    PREAPPROVAL_VISIBILITY_TIMEOUT_MS,
} from './preapproval-pending.ts'

const party = 'alice::1220'
const key = 'dso::1220:Amulet'
const row = {
    key,
    kind: 'amulet',
    registryPartyId: 'dso::1220',
    instrumentId: 'Amulet',
} as const
const read = (enabled: boolean): PreapprovalStatus[] => [{ ...row, enabled }]
const failed: PreapprovalStatus[] = [{ ...row, error: 'scan is down' }]

describe('annotate', () => {
    it('keeps a toggle pending until a read shows it or the wait is over', async () => {
        const pending = createPreapprovalPending(inMemoryPendingToggleStore())
        const late = PREAPPROVAL_VISIBILITY_TIMEOUT_MS

        // A read that shows the toggle retires it, so a later change from
        // elsewhere reads as it is.
        await pending.record(party, key, true, 0)
        expect(await pending.annotate(party, read(false), 1)).toEqual([
            {
                ...row,
                enabled: false,
                pending: { enabled: true, deadline: late },
            },
        ])
        expect(await pending.annotate(party, read(true), 2)).toEqual(read(true))
        expect(await pending.annotate(party, read(false), 3)).toEqual(
            read(false)
        )

        // A failed read keeps it, pending until the wait is over; then it
        // is not visible once, and the reads are plain again.
        await pending.record(party, key, true, 0)
        expect(await pending.annotate(party, failed, 1)).toEqual([
            { ...failed[0], pending: { enabled: true, deadline: late } },
        ])
        expect(await pending.annotate(party, failed, late)).toEqual(failed)
        expect(await pending.annotate(party, read(false), late)).toEqual([
            { ...row, enabled: false, notVisible: { enabled: true } },
        ])
        expect(await pending.annotate(party, read(false), late)).toEqual(
            read(false)
        )
    })
})
