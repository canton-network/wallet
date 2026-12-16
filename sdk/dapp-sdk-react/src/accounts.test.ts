// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { alice, bob } from './__tests__/fake-sdk.ts'
import { normalizeAccounts } from './accounts.ts'
import { toError } from './errors.ts'

describe('normalizeAccounts', () => {
    it('keeps an array', () => {
        expect(normalizeAccounts([alice, bob])).toEqual([alice, bob])
    })

    it('drops array entries without a partyId', () => {
        expect(
            normalizeAccounts([alice, null, { partyId: 1 }, 'bob', bob])
        ).toEqual([alice, bob])
    })

    it('wraps a single wallet', () => {
        expect(normalizeAccounts(alice)).toEqual([alice])
    })

    it('returns no accounts for anything else', () => {
        expect(normalizeAccounts(null)).toEqual([])
        expect(normalizeAccounts({ partyId: 1 })).toEqual([])
        expect(normalizeAccounts('alice')).toEqual([])
    })
})

describe('toError', () => {
    it('keeps an Error', () => {
        const error = new TypeError('boom')
        expect(toError(error)).toBe(error)
    })

    it('wraps an object with a message, and keeps it as the cause', () => {
        const thrown = { code: 4001, message: 'User rejected' }
        const error = toError(thrown)
        expect(error.message).toBe('User rejected')
        expect(error.cause).toBe(thrown)
    })

    it('wraps anything else', () => {
        expect(toError('boom').message).toBe('boom')
    })
})
