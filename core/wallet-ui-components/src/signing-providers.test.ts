// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
    signingProviderHint,
    signingProviderLabel,
} from './signing-providers.ts'

describe('signingProviderLabel', () => {
    it('names known providers for people', () => {
        expect(signingProviderLabel('participant')).toBe('Participant node')
        expect(signingProviderLabel('wallet-kernel')).toBe(
            'Wallet Gateway (test keys only)'
        )
        expect(signingProviderLabel('bitgo')).toBe('BitGo')
    })

    it('falls back to the id for unknown providers', () => {
        expect(signingProviderLabel('custom-hsm')).toBe('custom-hsm')
    })
})

describe('signingProviderHint', () => {
    it('explains the participant node and the Wallet Gateway apart', () => {
        expect(signingProviderHint('participant')).toMatch(/participant node/)
        expect(signingProviderHint('wallet-kernel')).toMatch(
            /development and testing only/
        )
    })

    it('gives every external provider the same hint', () => {
        const hints = [
            'fireblocks',
            'blockdaemon',
            'dfns',
            'securosys',
            'bitgo',
            'custom-hsm',
        ].map(signingProviderHint)
        expect(new Set(hints).size).toBe(1)
        expect(hints[0]).toMatch(/external signing provider/)
    })

    it('says what the choice is for while nothing is selected', () => {
        expect(signingProviderHint('')).toMatch(/holds this party's key/)
    })
})
