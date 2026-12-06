// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PartyId } from '@canton-network/core-types'
import {
    useMutation,
    useMutationState,
    useQuery,
    useQueryClient,
} from '@tanstack/react-query'
import { useMemo } from 'react'

import { useAmuletClient } from './AmuletContext.ts'
import { PREAPPROVAL_POLL_INTERVAL_MS } from './preapproval-pending.ts'
import { preapprovalRows, type PreapprovalRow } from './preapproval-rows.ts'
import { tokenQueryKeys } from './query-keys.ts'
import { useTokenContext } from './useTokenContext.ts'
import { refreshTransactionHistory } from './useTransactionHistory.ts'

export interface PreapprovalRowsResult {
    rows: PreapprovalRow[]
    /** `null` when Amulet isn't set up for the network. */
    amuletRegistryUrl: string | null | undefined
    isLoading: boolean
    error: Error | null
}

/** A row per instrument of the network's registries. */
export function usePreapprovalRows(): PreapprovalRowsResult {
    const client = useAmuletClient()
    const { instruments, isLoading } = useTokenContext()
    const registryUrl = useQuery({
        queryKey: tokenQueryKeys.amulet.registryUrl(),
        queryFn: () => {
            if (!client) throw new Error('The Amulet client is not ready')
            return client.amulet.registryUrl()
        },
        enabled: !!client,
        staleTime: Infinity,
    })
    const rows = useMemo(
        () => preapprovalRows(instruments, registryUrl.data),
        [instruments, registryUrl.data]
    )
    return {
        rows,
        amuletRegistryUrl: registryUrl.data,
        isLoading: isLoading || registryUrl.isPending,
        error: registryUrl.error,
    }
}

export interface TogglePreapprovalArgs {
    row: Pick<
        PreapprovalRow,
        'key' | 'kind' | 'registryPartyId' | 'registryUrl'
    > & {
        instrument: { id: string }
    }
    /** The state to move to. */
    enabled: boolean
}

/**
 * Turns a row's preapproval on or off. It resolves once executed and the
 * status is read again; the client keeps the toggle until the status shows
 * it, and the row says "Updating…" meanwhile.
 */
export function useTogglePreapproval(partyId: PartyId | undefined) {
    const client = useAmuletClient()
    const queryClient = useQueryClient()

    return useMutation({
        mutationKey: tokenQueryKeys.amulet.toggle(partyId),
        mutationFn: async ({ row, enabled }: TogglePreapprovalArgs) => {
            if (!client) throw new Error('The Amulet client is not ready')
            if (!partyId) throw new Error('No party to change')
            const params = {
                partyId,
                kind: row.kind,
                registryPartyId: row.registryPartyId,
                instrumentId: row.instrument.id,
                registryUrl: row.registryUrl,
            }
            await (enabled
                ? client.amulet.preapproval.enable(params)
                : client.amulet.preapproval.disable(params))
        },
        // A failed toggle may have executed too. The status from before the
        // write is dropped, also for a page that isn't showing it now, and
        // the toggle stays pending until the read that starts now arrives.
        onSettled: () => {
            void queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.holdings.forParty(partyId),
            })
            void refreshTransactionHistory(queryClient)
            return queryClient.resetQueries({
                queryKey: tokenQueryKeys.amulet.preapprovals.forParty(partyId),
            })
        },
    })
}

export type PreapprovalRowState =
    | { state: 'checking' }
    /** `coversOtherInstruments`: it isn't withdrawn for this row alone. */
    | { state: 'enabled'; coversOtherInstruments: boolean }
    | { state: 'disabled' }
    /** A toggle to `enabled` is executing, or waiting to show. */
    | { state: 'updating'; enabled: boolean }
    /** A toggle to `enabled` executed, but didn't show in time. */
    | { state: 'not-visible'; enabled: boolean }
    /** Never shown as disabled: the state on the ledger is unknown. */
    | { state: 'error'; error: string }

/** What a row says in each state but `error`. */
export const PREAPPROVAL_STATUS_LABEL = {
    checking: 'Checking…',
    enabled: 'Enabled',
    disabled: 'Disabled',
    updating: 'Updating…',
    'not-visible': 'Not visible yet',
} as const satisfies Record<
    Exclude<PreapprovalRowState['state'], 'error'>,
    string
>

/** Where the row's switch points: while a toggle waits, where it is going. */
export const preapprovalSwitchOn = (state: PreapprovalRowState): boolean =>
    state.state === 'updating' || state.state === 'not-visible'
        ? state.enabled
        : state.state === 'enabled'

export interface PreapprovalStatusesResult {
    stateOf(key: string): PreapprovalRowState
    /** The whole read failed, so every row is in error. */
    isError: boolean
    /** Reads every row's status again. */
    refetch(): void
}

/**
 * Every row's status for `partyId`, in one query. While a toggle waits to
 * show, the query polls; the client says when it has shown or timed out.
 */
export function usePreapprovalStatuses(
    partyId: PartyId | undefined,
    rows: readonly Pick<PreapprovalRow, 'key'>[]
): PreapprovalStatusesResult {
    const client = useAmuletClient()
    const toggling = useMutationState({
        filters: {
            mutationKey: tokenQueryKeys.amulet.toggle(partyId),
            status: 'pending',
        },
        select: (mutation) =>
            mutation.state.variables as TogglePreapprovalArgs | undefined,
    })
    const rowKeys = useMemo(
        () =>
            rows
                .map(({ key }) => key)
                .sort()
                .join('\n'),
        [rows]
    )

    const query = useQuery({
        queryKey: tokenQueryKeys.amulet.preapprovals.forRows(partyId, rowKeys),
        queryFn: () => {
            if (!client) throw new Error('The Amulet client is not ready')
            if (!partyId) throw new Error('No party to read')
            return client.amulet.preapproval.status(partyId)
        },
        enabled: !!client && !!partyId && rowKeys !== '',
        // Until one read after the last pending toggle's wait is over, so
        // that read says "Not visible yet". Bounded even when the data is
        // from before a failed read.
        refetchInterval: (current) =>
            current.state.data?.some(
                ({ pending }) =>
                    pending &&
                    Date.now() < pending.deadline + PREAPPROVAL_POLL_INTERVAL_MS
            )
                ? PREAPPROVAL_POLL_INTERVAL_MS
                : false,
    })

    return {
        stateOf(key) {
            const toggle = toggling.find((args) => args?.row.key === key)
            if (toggle) return { state: 'updating', enabled: toggle.enabled }
            // A failed refetch keeps the old data, which may be out of date.
            if (query.isError) {
                return { state: 'error', error: query.error.message }
            }
            const status = query.data?.find(
                (candidate) => candidate.key === key
            )
            if (!status) return { state: 'checking' }
            // A failed read while a toggle waits keeps the row updating.
            if (status.pending) {
                return Date.now() < status.pending.deadline
                    ? { state: 'updating', enabled: status.pending.enabled }
                    : { state: 'not-visible', enabled: status.pending.enabled }
            }
            if (status.error !== undefined) {
                return { state: 'error', error: status.error }
            }
            if (status.notVisible) {
                return {
                    state: 'not-visible',
                    enabled: status.notVisible.enabled,
                }
            }
            return status.enabled
                ? {
                      state: 'enabled',
                      coversOtherInstruments: !!status.coversOtherInstruments,
                  }
                : { state: 'disabled' }
        },
        isError: query.isError,
        refetch: () => void query.refetch(),
    }
}
