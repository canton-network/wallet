// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { preapprovalRows } from './preapproval-rows.ts'
import type { RegistryInstrument } from './registry-instrument.ts'

const instrument = (admin: string, registryUrl: string): RegistryInstrument =>
    ({
        id: 'Amulet',
        admin,
        registryUrl,
        name: 'Amulet',
        symbol: 'AMT',
        decimals: 10,
    }) as RegistryInstrument

describe('preapprovalRows', () => {
    it('counts Amulet only from the Amulet registry', () => {
        const instruments = new Map([
            [
                'dso::1220',
                [instrument('dso::1220', 'http://scan.localhost:4000/')],
            ],
            [
                'other::1220',
                [instrument('other::1220', 'https://other.example/')],
            ],
        ])

        const kinds = (amuletRegistryUrl: string | null) =>
            preapprovalRows(instruments, amuletRegistryUrl).map(
                ({ registryPartyId, kind }) => [registryPartyId, kind]
            )

        expect(kinds('http://scan.localhost:4000')).toEqual([
            ['dso::1220', 'amulet'],
            ['other::1220', 'utility'],
        ])
        expect(kinds(null)).toEqual([
            ['dso::1220', 'utility'],
            ['other::1220', 'utility'],
        ])
    })
})
