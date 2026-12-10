// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import { alice, amuletInstrument } from './__tests__/fixtures.ts'
import type { AmuletClient, PreapprovalStatus } from './amulet-client.ts'
import { AmuletProvider } from './AmuletProvider.tsx'
import { preapprovalRows } from './preapproval-rows.ts'
import {
    usePreapprovalStatuses,
    useTogglePreapproval,
    type PreapprovalRowState,
    type TogglePreapprovalArgs,
} from './usePreapprovals.ts'

it('keeps an executed toggle pending until a fresh status shows it', async () => {
    const rows = preapprovalRows(
        new Map([[amuletInstrument.admin, [amuletInstrument]]]),
        amuletInstrument.registryUrl
    )
    const [row] = rows
    const initial = {
        key: row.key,
        kind: row.kind,
        registryPartyId: row.registryPartyId,
        instrumentId: row.instrument.id,
        enabled: false,
    }
    const execution = Promise.withResolvers<void>()
    const read = Promise.withResolvers<PreapprovalStatus[]>()
    const enable = vi.fn().mockReturnValue(execution.promise)
    const status = vi
        .fn()
        .mockResolvedValueOnce([initial])
        .mockReturnValueOnce(read.promise)
    const client = {
        amulet: {
            registryUrl: async () => amuletInstrument.registryUrl,
            isDevNet: async () => true,
            tap: vi.fn(),
            preapproval: { status, enable, disable: vi.fn() },
        },
    } satisfies AmuletClient

    const queryClient = new QueryClient()
    const root = createRoot(document.createElement('div'))
    let state: PreapprovalRowState | undefined
    let toggle: ((args: TogglePreapprovalArgs) => Promise<void>) | undefined

    function Probe() {
        state = usePreapprovalStatuses(alice, rows).stateOf(row.key)
        toggle = useTogglePreapproval(alice).mutateAsync
        return null
    }

    try {
        root.render(
            createElement(
                QueryClientProvider,
                { client: queryClient },
                createElement(AmuletProvider, {
                    client,
                    children: createElement(Probe),
                })
            )
        )

        await vi.waitFor(() => expect(state).toEqual({ state: 'disabled' }))
        const toggled = toggle?.({ row, enabled: true })
        await vi.waitFor(() =>
            expect(state).toEqual({ state: 'updating', enabled: true })
        )
        expect(enable).toHaveBeenCalledExactlyOnceWith({
            partyId: alice,
            kind: row.kind,
            registryPartyId: row.registryPartyId,
            instrumentId: row.instrument.id,
            registryUrl: row.registryUrl,
        })

        execution.resolve()
        await vi.waitFor(() => expect(status).toHaveBeenCalledTimes(2))
        expect(state).toEqual({ state: 'updating', enabled: true })

        read.resolve([{ ...initial, enabled: true }])
        await toggled
        await vi.waitFor(() =>
            expect(state).toEqual({
                state: 'enabled',
                coversOtherInstruments: false,
            })
        )
    } finally {
        root.unmount()
        queryClient.clear()
    }
})
