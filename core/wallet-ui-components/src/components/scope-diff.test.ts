// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, describe, expect, it } from 'vitest'

import type { ScopesDiff } from '../logic/scopes.ts'
import './scope-diff.ts'
import type { WgScopeDiff } from './scope-diff.ts'

const render = (diff: ScopesDiff) =>
    fixture<WgScopeDiff>(html`<wg-scope-diff .diff=${diff}></wg-scope-diff>`)

const sections = (el: WgScopeDiff) =>
    [...el.shadowRoot!.querySelectorAll('.alert')].map((alert) => ({
        variant: [...alert.classList].find((c) => c.startsWith('alert-')),
        scopes: [
            ...(alert
                .querySelector('wg-scope-list')
                ?.shadowRoot?.querySelectorAll('.scope') ?? []),
        ].map((scope) => scope.textContent),
    }))

describe('wg-scope-diff', () => {
    afterEach(() => {
        document.body.innerHTML = ''
    })

    it('renders nothing without differences', async () => {
        const el = await render({
            missing: [],
            extraRecognized: [],
            extraUnrecognized: [],
        })

        expect(sections(el)).toEqual([])
    })

    it('lists extra, missing and unrecognized scopes, most severe first', async () => {
        const el = await render({
            missing: ['users:self'],
            extraRecognized: ['ledger:act'],
            extraUnrecognized: ['offline_access'],
        })

        expect(sections(el)).toEqual([
            { variant: 'alert-danger', scopes: ['ledger:act'] },
            { variant: 'alert-warning', scopes: ['users:self'] },
            { variant: 'alert-secondary', scopes: ['offline_access'] },
        ])
    })
})
