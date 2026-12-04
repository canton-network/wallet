// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest'

import {
    loadMore,
    MAX_CHUNKS_PER_LOAD,
    type NextPageResult,
} from './load-more.ts'

/** A chunk, by the rows it holds for the filter. */
type Page = { rows: number }

/**
 * A history holding `loaded` chunks, whose reads append `chunks` in turn.
 * The last chunk is at the ledger start.
 */
function history(loaded: Page[], chunks: Page[]) {
    const pages = [...loaded]
    const fetchNextPage = vi.fn(async (): Promise<NextPageResult<Page>> => {
        pages.push(chunks[pages.length - loaded.length]!)
        return {
            data: { pages: [...pages] },
            hasNextPage: pages.length < loaded.length + chunks.length,
            isError: false,
        }
    })
    return {
        fetchNextPage,
        hasVisibleRow: (page: Page) => page.rows > 0,
        pageCount: loaded.length,
    }
}

describe('loadMore', () => {
    it('reads chunks until one adds a row', async () => {
        const reads = history(
            [{ rows: 3 }],
            [{ rows: 0 }, { rows: 0 }, { rows: 1 }, { rows: 2 }]
        )

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(3)
    })

    it('checks only the appended chunk, not the rows loaded before', async () => {
        const reads = history([{ rows: 3 }], [{ rows: 0 }, { rows: 1 }])

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(2)
    })

    it('stops at the ledger start', async () => {
        const reads = history([{ rows: 0 }], [{ rows: 0 }, { rows: 0 }])

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(2)
    })

    it('stops when a read fails', async () => {
        const reads = history([{ rows: 0 }], [{ rows: 0 }, { rows: 0 }])
        reads.fetchNextPage.mockResolvedValueOnce({
            data: { pages: [{ rows: 0 }] },
            hasNextPage: true,
            isError: true,
        })

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(1)
    })

    it('stops when no chunk was appended', async () => {
        const reads = history([{ rows: 0 }, { rows: 0 }], [{ rows: 0 }])
        // A refresh kept the newest chunk only.
        reads.fetchNextPage.mockResolvedValueOnce({
            data: { pages: [{ rows: 0 }] },
            hasNextPage: true,
            isError: false,
        })

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(1)
    })

    it('stops after the most chunks a click reads', async () => {
        const reads = history(
            [],
            Array.from({ length: MAX_CHUNKS_PER_LOAD + 2 }, () => ({ rows: 0 }))
        )

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(MAX_CHUNKS_PER_LOAD)
    })
})
