// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { keepLoading, MAX_CHUNKS_PER_LOAD } from './load-more.ts'

describe('keepLoading', () => {
    it('reads another chunk while the chunks read added no row', () => {
        expect(
            keepLoading({ rowsAdded: 0, chunksRead: 1, hasNextPage: true })
        ).toBe(true)
    })

    it('stops once a chunk adds a row', () => {
        expect(
            keepLoading({ rowsAdded: 1, chunksRead: 1, hasNextPage: true })
        ).toBe(false)
    })

    it('stops at the ledger start', () => {
        expect(
            keepLoading({ rowsAdded: 0, chunksRead: 1, hasNextPage: false })
        ).toBe(false)
    })

    it('stops after the most chunks a click reads', () => {
        expect(
            keepLoading({
                rowsAdded: 0,
                chunksRead: MAX_CHUNKS_PER_LOAD - 1,
                hasNextPage: true,
            })
        ).toBe(true)
        expect(
            keepLoading({
                rowsAdded: 0,
                chunksRead: MAX_CHUNKS_PER_LOAD,
                hasNextPage: true,
            })
        ).toBe(false)
    })
})
