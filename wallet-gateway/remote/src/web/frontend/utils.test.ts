// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import '@canton-network/core-wallet-ui-components'

import {
    fetchDappApiUrl,
    getScopesFromUrl,
    showToast,
    withScopesQuery,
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

describe('scopes query', () => {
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

        expect(getScopesFromUrl()).toEqual(['ledger:read', 'l:pkg:#pkg-one'])
    })

    it('leaves the href unchanged without scopes', () => {
        expect(withScopesQuery('/login/', [])).toBe('/login/')
    })

    it('round-trips scopes through the query', () => {
        const href = withScopesQuery('/login/', ['ledger:read', 'l:pkg:#a&b'])
        window.history.replaceState(null, '', href)

        expect(getScopesFromUrl()).toEqual(['ledger:read', 'l:pkg:#a&b'])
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
