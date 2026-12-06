// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PreapprovalStatus } from './amulet-client.ts'

/** How often the page reads the statuses while a toggle waits to show. */
export const PREAPPROVAL_POLL_INTERVAL_MS = 5_000

/**
 * How long a toggle waits to show before its row says "Not visible yet".
 * The validator accepts an Amulet proposal in its automation, and scan
 * then lags the ledger.
 */
export const PREAPPROVAL_VISIBILITY_TIMEOUT_MS = 3 * 60_000

/** A toggle to `enabled` that executed at `executedAt` and hasn't shown yet. */
export interface PendingToggle {
    enabled: boolean
    executedAt: number
}

/** A party's pending toggles, by row key. */
export type PendingToggles = Record<string, PendingToggle>

/** Where the pending toggles are kept, per party. */
export interface PendingToggleStore {
    get(partyId: string): Promise<PendingToggles>
    set(partyId: string, toggles: PendingToggles): Promise<void>
}

/** Keeps the pending toggles in memory, for as long as the store lives. */
export function inMemoryPendingToggleStore(): PendingToggleStore {
    const byParty = new Map<string, PendingToggles>()
    return {
        get: async (partyId) => byParty.get(partyId) ?? {},
        set: async (partyId, toggles) => void byParty.set(partyId, toggles),
    }
}

export interface PreapprovalPending {
    /** Records a toggle that executed, or may have, at `now`. */
    record(
        partyId: string,
        rowKey: string,
        enabled: boolean,
        now?: number
    ): Promise<void>
    /**
     * Marks each status whose toggle hasn't shown yet as `pending`, or
     * once the wait is over, as `notVisible` a single time. A read that
     * shows the toggle retires it; a failed read keeps it.
     */
    annotate(
        partyId: string,
        statuses: PreapprovalStatus[],
        now?: number
    ): Promise<PreapprovalStatus[]>
}

/**
 * The toggles that executed but that the status reads don't show yet, kept
 * by the client so that the wait outlives the page.
 */
export function createPreapprovalPending(
    store: PendingToggleStore
): PreapprovalPending {
    return {
        async record(partyId, rowKey, enabled, now = Date.now()) {
            const toggles = await store.get(partyId)
            await store.set(partyId, {
                ...toggles,
                [rowKey]: { enabled, executedAt: now },
            })
        },
        async annotate(partyId, statuses, now = Date.now()) {
            const toggles = await store.get(partyId)
            const kept: PendingToggles = { ...toggles }
            const annotated = statuses.map((status): PreapprovalStatus => {
                const toggle = toggles[status.key]
                if (!toggle || status.error !== undefined) return status
                delete kept[status.key]
                if (status.enabled === toggle.enabled) return status
                if (
                    now <
                    toggle.executedAt + PREAPPROVAL_VISIBILITY_TIMEOUT_MS
                ) {
                    kept[status.key] = toggle
                    return { ...status, pending: { enabled: toggle.enabled } }
                }
                return { ...status, notVisible: { enabled: toggle.enabled } }
            })
            if (Object.keys(kept).length !== Object.keys(toggles).length) {
                await store.set(partyId, kept)
            }
            return annotated
        },
    }
}
