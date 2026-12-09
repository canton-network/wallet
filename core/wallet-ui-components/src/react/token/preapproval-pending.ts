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

/** A toggle to `enabled` that started at `executedAt` and hasn't shown yet. */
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
    /** Records a toggle that started executing at `now`. */
    record(
        partyId: string,
        rowKey: string,
        enabled: boolean,
        now?: number
    ): Promise<void>
    /** Drops a row's toggle, as when it wasn't submitted. */
    forget(partyId: string, rowKey: string): Promise<void>
    /**
     * Marks each status whose toggle hasn't shown yet as `pending` until
     * the wait is over, then as `notVisible` a single time. A read that
     * shows the toggle retires it. A failed read keeps it, and is pending
     * too until the wait is over.
     */
    annotate(
        partyId: string,
        statuses: PreapprovalStatus[],
        now?: number
    ): Promise<PreapprovalStatus[]>
}

/**
 * The toggles that executed but that the status reads don't show yet, kept
 * by the client so that the wait outlives the page. Its steps run one at a
 * time, so that a read's removals and a toggle's additions don't overwrite
 * each other: keep one instance per store.
 */
export function createPreapprovalPending(
    store: PendingToggleStore
): PreapprovalPending {
    let queue: Promise<unknown> = Promise.resolve()
    const serially = <T>(step: () => Promise<T>): Promise<T> => {
        const result = queue.then(step)
        queue = result.catch(() => {})
        return result
    }

    return {
        record: (partyId, rowKey, enabled, now = Date.now()) =>
            serially(async () => {
                const toggles = await store.get(partyId)
                await store.set(partyId, {
                    ...toggles,
                    [rowKey]: { enabled, executedAt: now },
                })
            }),
        forget: (partyId, rowKey) =>
            serially(async () => {
                const { [rowKey]: forgotten, ...kept } =
                    await store.get(partyId)
                if (forgotten) await store.set(partyId, kept)
            }),
        annotate: (partyId, statuses, now = Date.now()) =>
            serially(async () => {
                const toggles = await store.get(partyId)
                const kept: PendingToggles = { ...toggles }
                const annotated = statuses.map((status): PreapprovalStatus => {
                    const toggle = toggles[status.key]
                    if (!toggle) return status
                    const deadline =
                        toggle.executedAt + PREAPPROVAL_VISIBILITY_TIMEOUT_MS
                    const pending = { enabled: toggle.enabled, deadline }
                    if (status.error !== undefined) {
                        return now < deadline ? { ...status, pending } : status
                    }
                    delete kept[status.key]
                    if (status.enabled === toggle.enabled) return status
                    if (now < deadline) {
                        kept[status.key] = toggle
                        return { ...status, pending }
                    }
                    return {
                        ...status,
                        notVisible: { enabled: toggle.enabled },
                    }
                })
                if (Object.keys(kept).length !== Object.keys(toggles).length) {
                    await store.set(partyId, kept)
                }
                return annotated
            }),
    }
}
