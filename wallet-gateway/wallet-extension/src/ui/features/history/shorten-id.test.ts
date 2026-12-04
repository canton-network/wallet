// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { shortenId } from './shorten-id.ts'

describe('shortenId', () => {
    it('cuts a party ID’s hint and fingerprint apart', () => {
        expect(shortenId('carolanne::1220ff00aa11', 8)).toBe(
            'carolann…::1220ff00…'
        )
    })

    it('cuts another ID at the end and keeps a short one', () => {
        expect(shortenId('1220aa11bb22cc33', 12)).toBe('1220aa11bb22…')
        expect(shortenId('bob::1220', 8)).toBe('bob::1220')
    })
})
