// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, describe, expect, it } from 'vitest'

import './requested-scopes.ts'
import type { WgRequestedScopes } from './requested-scopes.ts'

const render = (scopes: string[] | undefined, origin = 'https://app.example') =>
    fixture<WgRequestedScopes>(
        html`<wg-requested-scopes
            .scopes=${scopes}
            .origin=${origin}
        ></wg-requested-scopes>`
    )

const text = (node: Node | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim()

const listedScopes = (el: WgRequestedScopes) =>
    [...el.shadowRoot!.querySelectorAll('.alert')].map((alert) => ({
        variant: [...alert.classList].find((c) => c.startsWith('alert-')),
        scopes: [
            ...(alert
                .querySelector('wg-scope-list')
                ?.shadowRoot?.querySelectorAll('.scope') ?? []),
        ].map((scope) => scope.textContent),
    }))

describe('wg-requested-scopes', () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })

    it('renders nothing when no scopes are requested', async () => {
        for (const scopes of [undefined, [], ['', ' ']]) {
            const el = await render(scopes)

            expect(listedScopes(el)).toEqual([])
            expect(text(el.shadowRoot)).toBe('')
        }
    })

    it('lists the requested scopes and explains what scopes do', async () => {
        const el = await render(['ledger:read', 'users:self'])

        expect(listedScopes(el)).toEqual([
            {
                variant: 'alert-info',
                scopes: ['ledger:read', 'users:self'],
            },
        ])
        expect(text(el.shadowRoot)).toBe(
            'https://app.example requests these ledger access scopes: Scopes limit what the dApp can do on the ledger on your behalf.'
        )
    })

    it('separates recognized and unrecognized scopes', async () => {
        const el = await render(['ledger:read', 'Iedger:act'])

        expect(listedScopes(el)).toEqual([
            { variant: 'alert-info', scopes: ['ledger:read'] },
            { variant: 'alert-warning', scopes: ['Iedger:act'] },
        ])
        expect(text(el.shadowRoot)).toContain(
            "Wallet Gateway doesn't recognize these scopes."
        )
    })

    it('warns that unrecognized scopes may give full access', async () => {
        const el = await render(['Iedger:read'])

        expect(listedScopes(el)).toEqual([
            { variant: 'alert-danger', scopes: ['Iedger:read'] },
        ])
        expect(text(el.shadowRoot)).toContain(
            "If the ledger doesn't recognize them either, the dApp gets full ledger access."
        )
    })

    it('names the dApp generically without an origin', async () => {
        const el = await render(['ledger:read'], '')

        expect(text(el.shadowRoot!.querySelector('strong'))).toBe('This dApp')
    })
})
