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

import type { PreapprovalStatus } from './amulet-client.ts'
import { useAmuletClient } from './AmuletContext.ts'
import { preapprovalRows, type PreapprovalRow } from './preapproval-rows.ts'
import { tokenQueryKeys } from './query-keys.ts'
import { useTokenContext } from './useTokenContext.ts'

/** How often a row's status is read while a toggle waits to show. */
export const PREAPPROVAL_POLL_INTERVAL_MS = 5_000

/**
 * How long a toggle waits to show before the row says "Not visible yet".
 * The validator accepts an Amulet proposal in its automation, and scan
 * then lags the ledger.
 */
export const PREAPPROVAL_VISIBILITY_TIMEOUT_MS = 3 * 60_000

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
    row: Pick<PreapprovalRow, 'key' | 'kind' | 'registryPartyId'> & {
        instrument: { id: string }
    }
    /** The state to move to. */
    enabled: boolean
}

/**
 * Turns a row's preapproval on or off. It resolves once executed; the row
 * then shows "Updating…" until its status flips. The mutation stays in the
 * query client meanwhile, so the wait survives leaving the page.
 */
export function useTogglePreapproval(partyId: PartyId | undefined) {
    const client = useAmuletClient()
    const queryClient = useQueryClient()

    return useMutation({
        mutationKey: tokenQueryKeys.amulet.toggle(partyId),
        // Kept until the wait is over, after the page has gone.
        gcTime:
            PREAPPROVAL_VISIBILITY_TIMEOUT_MS + PREAPPROVAL_POLL_INTERVAL_MS,
        mutationFn: async ({ row, enabled }: TogglePreapprovalArgs) => {
            if (!client) throw new Error('The Amulet client is not ready')
            if (!partyId) throw new Error('No party to change')
            const params = {
                partyId,
                kind: row.kind,
                registryPartyId: row.registryPartyId,
                instrumentId: row.instrument.id,
            }
            await (enabled
                ? client.amulet.preapproval.enable(params)
                : client.amulet.preapproval.disable(params))
            return { executedAt: Date.now() }
        },
        onSuccess: () => {
            void queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.amulet.preapprovals(partyId),
            })
        },
    })
}

export type PreapprovalRowState =
    | { state: 'checking' }
    | { state: 'enabled' }
    | { state: 'disabled' }
    /** A toggle to `enabled` is executing, or waiting to show. */
    | { state: 'updating'; enabled: boolean }
    /** A toggle to `enabled` executed, but didn't show in time. */
    | { state: 'not-visible'; enabled: boolean }
    /** Never shown as disabled: the state on the ledger is unknown. */
    | { state: 'error'; error: string }

interface Toggle {
    key: string
    enabled: boolean
    status: 'idle' | 'pending' | 'success' | 'error'
    executedAt: number | undefined
}

/** The newest toggle of a row that hasn't shown yet, if it may still. */
function waitingToggle(
    toggle: Toggle | undefined,
    status: PreapprovalStatus | undefined
): Toggle | undefined {
    return toggle?.status === 'success' &&
        toggle.executedAt !== undefined &&
        status?.enabled !== toggle.enabled
        ? toggle
        : undefined
}

const isWaiting = (toggle: Toggle | undefined, now: number) =>
    toggle?.executedAt !== undefined &&
    now < toggle.executedAt + PREAPPROVAL_VISIBILITY_TIMEOUT_MS

export interface PreapprovalStatusesResult {
    stateOf(key: string): PreapprovalRowState
    /** Reads every row's status again. */
    refetch(): void
}

/**
 * Every row's status for `partyId`, in one query. While a toggle waits to
 * show, the query polls, and stops once the status flips or the wait times
 * out.
 */
export function usePreapprovalStatuses(
    partyId: PartyId | undefined
): PreapprovalStatusesResult {
    const client = useAmuletClient()
    const toggles = useMutationState({
        filters: { mutationKey: tokenQueryKeys.amulet.toggle(partyId) },
        select: (mutation): Toggle => {
            const { variables, status, data } = mutation.state as {
                variables: TogglePreapprovalArgs | undefined
                status: Toggle['status']
                data: { executedAt: number } | undefined
            }
            return {
                key: variables?.row.key ?? '',
                enabled: variables?.enabled ?? false,
                status,
                executedAt: data?.executedAt,
            }
        },
    })
    // The mutation cache keeps them in the order they started.
    const latestToggles = useMemo(
        () => new Map(toggles.map((toggle) => [toggle.key, toggle])),
        [toggles]
    )

    const query = useQuery({
        queryKey: tokenQueryKeys.amulet.preapprovals(partyId),
        queryFn: () => {
            if (!client) throw new Error('The Amulet client is not ready')
            if (!partyId) throw new Error('No party to read')
            return client.amulet.preapproval.status(partyId)
        },
        enabled: !!client && !!partyId,
        refetchInterval: (current) => {
            const statuses = current.state.data
            const now = Date.now()
            return Array.from(latestToggles.values()).some((toggle) =>
                isWaiting(
                    waitingToggle(
                        toggle,
                        statuses?.find(({ key }) => key === toggle.key)
                    ),
                    now
                )
            )
                ? PREAPPROVAL_POLL_INTERVAL_MS
                : false
        },
    })

    // Each poll renders again, even with equal data, so a wait that has
    // timed out shows.
    const now = Math.max(Date.now(), query.dataUpdatedAt, query.errorUpdatedAt)

    return {
        stateOf(key) {
            const toggle = latestToggles.get(key)
            const status = query.data?.find(
                (candidate) => candidate.key === key
            )
            if (toggle?.status === 'pending') {
                return { state: 'updating', enabled: toggle.enabled }
            }
            const waiting = waitingToggle(toggle, status)
            if (waiting && isWaiting(waiting, now)) {
                return { state: 'updating', enabled: waiting.enabled }
            }
            if (waiting && status && status.error === undefined) {
                return { state: 'not-visible', enabled: waiting.enabled }
            }
            if (!status) {
                return query.isError
                    ? { state: 'error', error: query.error.message }
                    : { state: 'checking' }
            }
            if (status.error !== undefined) {
                return { state: 'error', error: status.error }
            }
            return { state: status.enabled ? 'enabled' : 'disabled' }
        },
        refetch: () => void query.refetch(),
    }
}
