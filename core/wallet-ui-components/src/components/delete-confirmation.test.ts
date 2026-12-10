// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { describe, expect, it, vi } from 'vitest'

import './delete-confirmation.ts'
import type { WgDeleteConfirmation } from './delete-confirmation.ts'

const render = (blockedReason = '') =>
    fixture<WgDeleteConfirmation>(
        html`<wg-delete-confirmation
            heading="Delete network"
            description="You can't undo this."
            confirmValue="net-1"
            buttonLabel="Delete Network"
            .blockedReason=${blockedReason}
        ></wg-delete-confirmation>`
    )

const type = async (el: WgDeleteConfirmation, text: string) => {
    const input = el.shadowRoot!.querySelector('input')!
    input.value = text
    input.dispatchEvent(new InputEvent('input'))
    await el.updateComplete
}

const button = (el: WgDeleteConfirmation) =>
    el.shadowRoot!.querySelector('button')!

describe('wg-delete-confirmation', () => {
    it('enables delete only once the exact value is typed', async () => {
        const el = await render()
        const onDelete = vi.fn()
        el.addEventListener('delete-confirm', onDelete)

        expect(button(el).disabled).toBe(true)
        await type(el, 'NET-1')
        expect(button(el).disabled).toBe(true)
        await type(el, 'net-1')
        expect(button(el).disabled).toBe(false)

        button(el).click()
        expect(onDelete).toHaveBeenCalledOnce()
    })

    it('starts over when it confirms something else', async () => {
        const el = await render()
        await type(el, 'net-1')

        el.confirmValue = 'net-2'
        await el.updateComplete

        expect(el.shadowRoot!.querySelector('input')!.value).toBe('')
        expect(button(el).disabled).toBe(true)
    })

    it('shows why deleting is blocked instead of the confirmation', async () => {
        const el = await render('Used by Main Net.')

        expect(el.shadowRoot!.textContent).toContain('Used by Main Net.')
        expect(el.shadowRoot!.textContent).not.toContain("You can't undo this.")
        expect(el.shadowRoot!.querySelector('input')).toBeNull()
        expect(button(el).disabled).toBe(true)
    })
})
