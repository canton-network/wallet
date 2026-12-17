// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { fixture } from '@open-wc/testing-helpers'
import { html } from 'lit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'

import './tooltip.ts'
import type { WgTooltip } from './tooltip.ts'

function isShown(el: WgTooltip) {
    return el.shadowRoot!.querySelector('.bubble')!.matches(':popover-open')
}

describe('wg-tooltip', () => {
    // The show and hide delays run on fake timers, so no test races the
    // clock. Animation frames and CSS transitions stay real.
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    afterEach(() => {
        document.body.innerHTML = ''
        vi.useRealTimers()
    })

    it('shows the text while the trigger is hovered', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip text="Details" .enterDelay=${0}
                ><span>Trigger</span></wg-tooltip
            >`
        )
        expect(isShown(el)).toBe(false)

        await userEvent.hover(el.querySelector('span')!)
        vi.runAllTimers()
        expect(isShown(el)).toBe(true)
        // Not hidden by page styles, e.g. Bootstrap's own .tooltip class
        const bubble = el.shadowRoot!.querySelector('[role="tooltip"]')!
        await expect.poll(() => getComputedStyle(bubble).opacity).toBe('1')
        expect(bubble.getBoundingClientRect().width).toBeGreaterThan(0)
        expect(bubble.textContent).toBe('Details')

        await userEvent.unhover(el.querySelector('span')!)
        vi.runAllTimers()
        expect(isShown(el)).toBe(false)
    })

    it('shows while the trigger has focus and hides on Escape', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip text="Details"
                ><button>Trigger</button></wg-tooltip
            >`
        )

        el.querySelector('button')!.focus()
        await el.updateComplete
        expect(isShown(el)).toBe(true)

        el.querySelector('button')!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        )
        await el.updateComplete
        expect(isShown(el)).toBe(false)
    })

    it('hides a hovered tooltip on Escape while focus is elsewhere', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip text="Details" .enterDelay=${0}
                ><span>Trigger</span></wg-tooltip
            >`
        )

        await userEvent.hover(el.querySelector('span')!)
        vi.runAllTimers()
        expect(isShown(el)).toBe(true)

        await userEvent.keyboard('{Escape}')
        expect(isShown(el)).toBe(false)
    })

    it('stays open while the trigger has keyboard focus', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip text="Details"
                ><button>Trigger</button></wg-tooltip
            >`
        )
        const button = el.querySelector('button')!

        await userEvent.hover(button)
        await userEvent.tab()
        expect(document.activeElement).toBe(button)
        expect(isShown(el)).toBe(true)

        await userEvent.unhover(button)
        vi.runAllTimers()
        expect(isShown(el)).toBe(true)
    })

    it('hides when the pointer leaves a clicked trigger', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip text="Details"
                ><button>Trigger</button></wg-tooltip
            >`
        )
        const button = el.querySelector('button')!

        await userEvent.click(button)
        expect(isShown(el)).toBe(true)

        await userEvent.unhover(button)
        vi.runAllTimers()
        expect(isShown(el)).toBe(false)
        expect(document.activeElement).toBe(button)
    })

    it('keeps only one tooltip open at a time', async () => {
        const el = await fixture<HTMLElement>(
            html`<div>
                <wg-tooltip text="First"><button>One</button></wg-tooltip>
                <wg-tooltip text="Second"><button>Two</button></wg-tooltip>
            </div>`
        )
        const [first, second] = Array.from(
            el.querySelectorAll<WgTooltip>('wg-tooltip')
        )

        first.querySelector('button')!.focus()
        expect(isShown(first)).toBe(true)
        // e.g. hovering another tooltip while the first one has focus
        second.dispatchEvent(new FocusEvent('focusin'))
        expect(isShown(second)).toBe(true)

        expect(isShown(first)).toBe(false)
    })

    it('opens on a click, for touch without hover, and closes on a click elsewhere', async () => {
        const el = await fixture<HTMLElement>(
            html`<div>
                <wg-tooltip text="Details"><span>Trigger</span></wg-tooltip>
                <p>Elsewhere</p>
            </div>`
        )
        const tooltip = el.querySelector<WgTooltip>('wg-tooltip')!

        tooltip.querySelector('span')!.click()
        expect(isShown(tooltip)).toBe(true)

        el.querySelector('p')!.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true, composed: true })
        )
        expect(isShown(tooltip)).toBe(false)
    })

    it('drops the tooltip role for interactive content', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip interactive
                ><span>Trigger</span
                ><a slot="content" href="#">Link</a></wg-tooltip
            >`
        )

        expect(el.shadowRoot!.querySelector('[role="tooltip"]')).toBeNull()
        expect(el.shadowRoot!.querySelector('[role="group"]')).not.toBeNull()
    })

    it('with truncate, shows the content only when it is cut off', async () => {
        const el = await fixture<WgTooltip>(
            html`<div style="width: 80px">
                <wg-tooltip truncate .enterDelay=${0}
                    ><span>Short</span></wg-tooltip
                >
                <wg-tooltip truncate .enterDelay=${0}
                    ><span>A value that doesn't fit</span></wg-tooltip
                >
            </div>`
        )
        const [fits, cutOff] = el.querySelectorAll<WgTooltip>('wg-tooltip')

        await userEvent.hover(fits!.querySelector('span')!)
        vi.runAllTimers()
        expect(isShown(fits!)).toBe(false)

        await userEvent.hover(cutOff!.querySelector('span')!)
        vi.runAllTimers()
        expect(isShown(cutOff!)).toBe(true)
        await cutOff!.updateComplete
        expect(
            cutOff!.shadowRoot!.querySelector('[role="tooltip"]')!.textContent
        ).toBe("A value that doesn't fit")
    })

    it('shows on hover only after a delay', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip text="Details"><span>Trigger</span></wg-tooltip>`
        )

        // Not userEvent.hover: Vitest advances fake timers while a pointer
        // action is pending, which would eat into the delay
        el.dispatchEvent(
            new PointerEvent('pointerenter', { pointerType: 'mouse' })
        )
        vi.advanceTimersByTime(el.enterDelay - 1)
        expect(isShown(el)).toBe(false)
        vi.advanceTimersByTime(1)
        expect(isShown(el)).toBe(true)
    })

    it('grows from the trigger when it flips at the viewport edge', async () => {
        const el = await fixture<WgTooltip>(
            html`<wg-tooltip
                style="position: fixed; right: 0; top: 0"
                .enterDelay=${0}
                text="A tooltip that is wider than its trigger"
                ><span>Edge</span></wg-tooltip
            >`
        )

        await userEvent.hover(el.querySelector('span')!)
        vi.runAllTimers()
        expect(isShown(el)).toBe(true)
        const bubble = el.shadowRoot!.querySelector<HTMLElement>('.bubble')!
        await expect.poll(() => bubble.style.transformOrigin).toBeTruthy()
        const [x] = bubble.style.transformOrigin.split(' ').map(parseFloat)
        // Opens to the left of the trigger, so it grows from its right side
        expect(x).toBeGreaterThan(bubble.offsetWidth / 2)
    })
})
