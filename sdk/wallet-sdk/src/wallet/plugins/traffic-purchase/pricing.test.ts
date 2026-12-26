// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect } from 'vitest'

import { assetNeededFor, sumAmounts } from './pricing.ts'

/**
 * Throw away coverage test for the pure pricing helpers. A fuller test that
 * checks the figures against the ledger's own arithmetic comes in a later PR.
 */
describe('traffic pricing', () => {
    describe('assetNeededFor', () => {
        it('divides the traffic by the rate', () => {
            expect(assetNeededFor('1048576', '1048576')).toBe('1')
        })

        it('rounds up to avoid undercharging when the division is inexact', () => {
            expect(assetNeededFor('1', '3')).toBe('0.3333333334')
        })

        it('rejects a non-positive rate', () => {
            expect(() => assetNeededFor('10', '0')).toThrow()
        })
    })

    describe('sumAmounts', () => {
        it('adds the amounts', () => {
            expect(sumAmounts(['1', '2.5'])).toBe('3.5')
        })
    })
})
