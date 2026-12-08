// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import '@canton-network/core-wallet-ui-components'

import {
    fetchDappApiUrl,
    getRequestedScopesFromUrl,
    normalizeScopes,
    sameScopes,
    showToast,
} from './utils.ts'

describe('showToast', () => {
    afterEach(() => {
        // make sure toast is gone from DOM
        document.body.innerHTML = ''
    })

    it('appends a toast element to the document body', () => {
        showToast('Title', 'Message body', 'success')

        const toast = document.body.querySelector('custom-toast')
        expect(toast).not.toBeNull()
        expect((toast as HTMLElement & { title: string }).title).toBe('Title')
        expect((toast as HTMLElement & { message: string }).message).toBe(
            'Message body'
        )
        expect((toast as HTMLElement & { type: string }).type).toBe('success')
    })
})

describe('getRequestedScopesFromUrl', () => {
    const originalUrl = window.location.href

    afterEach(() => {
        window.history.replaceState(null, '', originalUrl)
    })

    it('reads every scopes param from the current URL', () => {
        window.history.replaceState(
            null,
            '',
            '?scopes=ledger%3Aread&other=1&scopes=l%3Apkg%3A%23pkg-one'
        )

        expect(getRequestedScopesFromUrl()).toEqual([
            'ledger:read',
            'l:pkg:#pkg-one',
        ])
    })

    it('returns no scopes for an empty scopes param', () => {
        window.history.replaceState(null, '', '?scopes=')

        expect(getRequestedScopesFromUrl()).toEqual([])
    })

    it('returns undefined without a scopes param', () => {
        window.history.replaceState(null, '', '?other=1')

        expect(getRequestedScopesFromUrl()).toBeUndefined()
    })
})

describe('normalizeScopes', () => {
    it('trims scopes and drops empty and duplicate ones', () => {
        expect(
            normalizeScopes([' ledger:read', '', 'users:self ', 'ledger:read'])
        ).toEqual(['ledger:read', 'users:self'])
    })
})

describe('sameScopes', () => {
    it('ignores order, whitespace and duplicates', () => {
        expect(
            sameScopes(
                ['ledger:read', 'users:self'],
                [' users:self', 'ledger:read', 'ledger:read']
            )
        ).toBe(true)
    })

    it('treats no scopes as equal to no scopes', () => {
        expect(sameScopes([], [''])).toBe(true)
    })

    it('treats a subset as different', () => {
        expect(sameScopes(['ledger:read'], ['ledger:read', 'users:self'])).toBe(
            false
        )
    })

    it('treats no scopes as different from some scopes', () => {
        expect(sameScopes([], ['ledger:read'])).toBe(false)
    })
})

describe('fetchDappApiUrl', () => {
    const originalFetch = globalThis.fetch

    afterEach(() => {
        globalThis.fetch = originalFetch
    })

    it('returns dappApiUrl from the well-known gateway config', async () => {
        globalThis.fetch = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    userPath: 'http://localhost:3030/api/v0/user',
                    dappApiUrl: 'http://localhost:3030/api/v0/dapp',
                }),
                { status: 200 }
            )
        )

        await expect(fetchDappApiUrl()).resolves.toBe(
            'http://localhost:3030/api/v0/dapp'
        )
    })

    it('falls back to the default dapp path when config fetch fails', async () => {
        globalThis.fetch = vi.fn().mockRejectedValue(new Error('network error'))

        await expect(fetchDappApiUrl()).resolves.toBe(
            `${window.location.origin}/api/v0/dapp`
        )
    })
})
