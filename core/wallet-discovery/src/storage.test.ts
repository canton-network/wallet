// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
    clearPersistedSession,
    loadPersistedSession,
    persistSession,
} from './storage.ts'

describe('discovery session storage', () => {
    beforeEach(() => {
        const items = new Map<string, string>()
        vi.stubGlobal('localStorage', {
            getItem: vi.fn((key: string) => items.get(key) ?? null),
            setItem: vi.fn((key: string, value: string) => {
                items.set(key, value)
            }),
            removeItem: vi.fn((key: string) => {
                items.delete(key)
            }),
        })
    })

    afterEach(() => {
        vi.restoreAllMocks()
        vi.unstubAllGlobals()
    })

    it('persists, loads, and clears the selected provider', () => {
        expect(loadPersistedSession()).toBeNull()

        persistSession('remote:test-wallet')
        expect(loadPersistedSession()).toEqual({
            providerId: 'remote:test-wallet',
        })

        clearPersistedSession()
        expect(loadPersistedSession()).toBeNull()
    })
    it('given malformed stored JSON returns no session', () => {
        vi.mocked(localStorage.getItem).mockReturnValueOnce('{')
        expect(loadPersistedSession()).toBeNull()
    })

    it('given read failures returns no session', () => {
        const error = new Error('Storage access denied')
        vi.mocked(localStorage.getItem).mockImplementationOnce(() => {
            throw error
        })

        expect(loadPersistedSession()).toBeNull()
    })

    it('given write failures does not persist a session', () => {
        const error = new Error('Storage quota exceeded')
        vi.mocked(localStorage.setItem).mockImplementationOnce(() => {
            throw error
        })

        expect(() => persistSession('remote:test-wallet')).not.toThrow()
        expect(loadPersistedSession()).toBeNull()
    })
})
