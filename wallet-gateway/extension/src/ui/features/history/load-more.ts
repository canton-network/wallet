// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** The most chunks one Load more click reads. */
export const MAX_CHUNKS_PER_LOAD = 5

/** What `fetchNextPage` resolves with, as far as Load more reads it. */
export interface NextPageResult<Page> {
    data?: { pages: Page[] } | undefined
    hasNextPage: boolean
    isError: boolean
}

/**
 * Reads older chunks until one adds a row for the current filter, the
 * ledger start is reached, a read fails, or the click has read its maximum.
 * Only the chunk each read appends is checked for a row.
 */
export async function loadMore<Page>({
    fetchNextPage,
    hasVisibleRow,
    pageCount,
}: {
    fetchNextPage: () => Promise<NextPageResult<Page>>
    hasVisibleRow: (page: Page) => boolean
    /** The chunks loaded before the click. */
    pageCount: number
}): Promise<void> {
    for (let chunksRead = 0; chunksRead < MAX_CHUNKS_PER_LOAD; chunksRead++) {
        const result = await fetchNextPage()
        if (result.isError) return
        const pages = result.data?.pages ?? []
        // No chunk was appended, e.g. a refresh dropped the older ones.
        const appended = pages.length > pageCount ? pages.at(-1) : undefined
        if (appended === undefined) return
        pageCount = pages.length
        if (hasVisibleRow(appended)) return
        if (!result.hasNextPage) return
    }
}
