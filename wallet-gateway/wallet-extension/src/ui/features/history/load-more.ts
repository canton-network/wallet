// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** The most chunks one Load more click reads. */
export const MAX_CHUNKS_PER_LOAD = 5

/**
 * Whether Load more reads another chunk: the chunks read so far added no
 * row for the current filter, an older chunk exists, and the click hasn't
 * read its maximum yet.
 */
export function keepLoading({
    rowsAdded,
    chunksRead,
    hasNextPage,
}: {
    rowsAdded: number
    chunksRead: number
    hasNextPage: boolean
}): boolean {
    return rowsAdded === 0 && hasNextPage && chunksRead < MAX_CHUNKS_PER_LOAD
}
