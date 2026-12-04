// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest'

import {
    loadMore,
    MAX_CHUNKS_PER_LOAD,
    type NextPageResult,
} from './load-more.ts'

/** A chunk, by its name and the rows it holds for the filter. */
type Page = { name: string; rows: number }

/** Chunks named `<prefix><index>`, holding the given rows. */
const pages = (prefix: string, ...rows: number[]): Page[] =>
    rows.map((count, index) => ({ name: `${prefix}${index}`, rows: count }))

/**
 * A history holding `loaded` chunks, whose reads append `chunks` in turn.
 * The last chunk is at the ledger start.
 */
function history(loaded: Page[], chunks: Page[]) {
    const read = [...loaded]
    const fetchNextPage = vi.fn(async (): Promise<NextPageResult<Page>> => {
        read.push(chunks[read.length - loaded.length]!)
        return {
            data: { pages: [...read] },
            hasNextPage: read.length < loaded.length + chunks.length,
            isError: false,
        }
    })
    return {
        fetchNextPage,
        hasVisibleRow: vi.fn((page: Page) => page.rows > 0),
        pageCount: loaded.length,
    }
}

describe('loadMore', () => {
    it('reads chunks until one adds a row', async () => {
        const chunks = pages('older', 0, 0, 1, 2)
        const reads = history(pages('loaded', 3), chunks)

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(3)
        expect(reads.hasVisibleRow.mock.calls).toEqual([
            [chunks[0]],
            [chunks[1]],
            [chunks[2]],
        ])
    })

    it('checks only the appended chunk, not the rows loaded before', async () => {
        const chunks = pages('older', 0, 1)
        const reads = history(pages('loaded', 3, 2), chunks)

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(2)
        expect(reads.hasVisibleRow.mock.calls).toEqual([
            [chunks[0]],
            [chunks[1]],
        ])
    })

    it('stops at the ledger start', async () => {
        const chunks = pages('older', 0, 0)
        const reads = history(pages('loaded', 0), chunks)

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(2)
        expect(reads.hasVisibleRow.mock.calls).toEqual([
            [chunks[0]],
            [chunks[1]],
        ])
    })

    it('stops when a read fails', async () => {
        const loaded = pages('loaded', 0)
        const reads = history(loaded, pages('older', 0, 0))
        // A failed read can still return the chunks, an appended one included.
        reads.fetchNextPage.mockResolvedValueOnce({
            data: { pages: [...loaded, ...pages('failed', 0)] },
            hasNextPage: true,
            isError: true,
        })

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(1)
        expect(reads.hasVisibleRow).not.toHaveBeenCalled()
    })

    it('stops when no chunk was appended', async () => {
        const loaded = pages('loaded', 0, 0)
        const reads = history(loaded, pages('older', 0))
        // A refresh kept the newest chunk only.
        reads.fetchNextPage.mockResolvedValueOnce({
            data: { pages: loaded.slice(0, 1) },
            hasNextPage: true,
            isError: false,
        })

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(1)
        expect(reads.hasVisibleRow).not.toHaveBeenCalled()
    })

    it('stops after the most chunks a click reads', async () => {
        const chunks = pages(
            'older',
            ...Array.from({ length: MAX_CHUNKS_PER_LOAD + 2 }, () => 0)
        )
        const reads = history([], chunks)

        await loadMore(reads)

        expect(reads.fetchNextPage).toHaveBeenCalledTimes(MAX_CHUNKS_PER_LOAD)
        expect(reads.hasVisibleRow.mock.calls).toEqual(
            chunks.slice(0, MAX_CHUNKS_PER_LOAD).map((chunk) => [chunk])
        )
    })
})
