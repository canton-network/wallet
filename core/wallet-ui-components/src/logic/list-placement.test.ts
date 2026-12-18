// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { listPlacement } from './list-placement.ts'

// A 600px tall popup, like a browser extension's
const viewportHeight = 600

describe('listPlacement', () => {
    it('opens below a field with room for the list below', () => {
        const placement = listPlacement(
            { top: 100, bottom: 140 },
            viewportHeight,
            200
        )

        expect(placement.side).toBe('below')
        expect(placement.maxHeight).toBeGreaterThanOrEqual(200)
    })

    it('opens below a field near the top even if the list does not fit', () => {
        const placement = listPlacement(
            { top: 100, bottom: 140 },
            viewportHeight,
            1000
        )

        expect(placement.side).toBe('below')
        expect(placement.maxHeight).toBeLessThan(600 - 140)
    })

    it('opens above a field near the bottom', () => {
        const placement = listPlacement(
            { top: 480, bottom: 520 },
            viewportHeight,
            256
        )

        expect(placement.side).toBe('above')
        expect(placement.maxHeight).toBeGreaterThanOrEqual(256)
        expect(placement.maxHeight).toBeLessThan(480)
    })

    it('stays below a field near the bottom when a short list fits there', () => {
        const placement = listPlacement(
            { top: 480, bottom: 520 },
            viewportHeight,
            60
        )

        expect(placement.side).toBe('below')
    })

    it('keeps the side of a list that is already open', () => {
        const placement = listPlacement(
            { top: 480, bottom: 520 },
            viewportHeight,
            256,
            'below'
        )

        expect(placement.side).toBe('below')
    })

    it('leaves a usable height when neither side has room', () => {
        const placement = listPlacement(
            { top: 10, bottom: 590 },
            viewportHeight,
            256
        )

        expect(placement.maxHeight).toBeGreaterThan(0)
    })
})
