// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { popup } from './popup.ts'

function createMockPopupWindow() {
    const win = {
        closed: false,
        location: { href: '' },
        focus: vi.fn(),
        close: vi.fn(() => {
            win.closed = true
        }),
        postMessage: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    }
    return win
}

describe('popup', () => {
    beforeEach(() => {
        popup.close()
    })

    afterEach(() => {
        popup.close()
        vi.restoreAllMocks()
    })

    it('opens a URL in a new window', () => {
        const mockWin = createMockPopupWindow()
        const openSpy = vi
            .spyOn(window, 'open')
            .mockReturnValue(mockWin as unknown as Window)

        const result = popup.open('https://example.com/wallet')

        expect(openSpy).toHaveBeenCalledWith(
            '',
            'wallet-popup',
            expect.stringContaining('width=400')
        )
        expect(mockWin.location.href).toBe('https://example.com/wallet')
        expect(mockWin.focus).toHaveBeenCalled()
        expect(result).toBe(mockWin)
    })

    it('renders a script into a blob URL', async () => {
        const mockWin = createMockPopupWindow()
        vi.spyOn(window, 'open').mockReturnValue(mockWin as unknown as Window)

        // Would end the inline script early if it were not escaped
        const text = '</script><!--<script>'
        popup.open({
            script: `document.body.append(${JSON.stringify(text)})`,
        })

        expect(mockWin.location.href).toMatch(/^blob:/)
        const iframe = document.createElement('iframe')
        iframe.src = mockWin.location.href
        document.body.append(iframe)
        await vi.waitFor(() =>
            expect(iframe.contentDocument!.body?.textContent).toContain(text)
        )
        iframe.remove()
    })

    it('closes the active popup window', () => {
        const mockWin = createMockPopupWindow()
        vi.spyOn(window, 'open').mockReturnValue(mockWin as unknown as Window)

        popup.open('https://example.com')
        popup.close()

        expect(mockWin.close).toHaveBeenCalled()
    })

    it('reuses the same popup window when opened again', () => {
        const mockWin = createMockPopupWindow()
        const openSpy = vi
            .spyOn(window, 'open')
            .mockReturnValue(mockWin as unknown as Window)

        popup.open('https://first.example')
        popup.open('https://second.example')

        expect(openSpy).toHaveBeenCalledTimes(1)
        expect(mockWin.location.href).toBe('https://second.example')
    })

    it('closes the popup on pagehide and opens a new window afterwards', () => {
        const firstWin = createMockPopupWindow()
        firstWin.close = vi.fn(() => {
            firstWin.closed = true
        })
        const secondWin = createMockPopupWindow()
        const openSpy = vi
            .spyOn(window, 'open')
            .mockReturnValueOnce(firstWin as unknown as Window)
            .mockReturnValueOnce(secondWin as unknown as Window)

        popup.open('https://first.example')

        window.dispatchEvent(new Event('pagehide'))

        expect(firstWin.close).toHaveBeenCalledTimes(1)

        const result = popup.open('https://second.example')

        expect(openSpy).toHaveBeenCalledTimes(2)
        expect(result).toBe(secondWin)
        expect(secondWin.location.href).toBe('https://second.example')
    })

    it('ignores pagehide when no popup is open', () => {
        const openSpy = vi.spyOn(window, 'open')

        expect(() => window.dispatchEvent(new Event('pagehide'))).not.toThrow()
        expect(openSpy).not.toHaveBeenCalled()
    })

    describe('origin handshake', () => {
        const walletOrigin = 'https://example.com'
        const handshake = {
            type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
            origin: window.location.origin,
        }
        let mockWin: ReturnType<typeof createMockPopupWindow>

        const ack = (origin: string, source: unknown = mockWin) => {
            const event = new MessageEvent('message', {
                origin,
                data: {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                    origin,
                },
            })
            // MessageEvent only accepts a real window as its source
            Object.defineProperty(event, 'source', { value: source })
            window.dispatchEvent(event)
        }

        beforeEach(() => {
            vi.useFakeTimers()
            mockWin = createMockPopupWindow()
            vi.spyOn(window, 'open').mockReturnValue(
                mockWin as unknown as Window
            )
        })

        afterEach(() => {
            popup.close()
            vi.useRealTimers()
        })

        it('is repeated to the popup until the wallet page ACKs', () => {
            popup.open(`${walletOrigin}/wallet`)
            vi.advanceTimersByTime(1000)

            expect(mockWin.postMessage.mock.calls).toEqual([
                [handshake, walletOrigin],
                [handshake, walletOrigin],
            ])

            ack(walletOrigin)

            expect(vi.getTimerCount()).toBe(0)
        })

        it('ignores ACKs from other origins and windows', () => {
            popup.open(`${walletOrigin}/wallet`)

            ack('https://other.example')
            ack(walletOrigin, window)
            vi.advanceTimersByTime(500)

            expect(mockWin.postMessage).toHaveBeenCalledOnce()
        })

        it('starts again when the same URL is reopened', () => {
            popup.open(`${walletOrigin}/wallet`)
            ack(walletOrigin)

            popup.open(`${walletOrigin}/wallet`)
            vi.advanceTimersByTime(500)

            expect(mockWin.postMessage).toHaveBeenCalledExactlyOnceWith(
                handshake,
                walletOrigin
            )
        })

        it('only targets the last opened URL', () => {
            popup.open('https://first.example')
            popup.open(walletOrigin)
            vi.advanceTimersByTime(500)

            expect(mockWin.postMessage).toHaveBeenCalledExactlyOnceWith(
                handshake,
                walletOrigin
            )
        })

        it.each([
            ['the popup is closed', () => popup.close()],
            [
                'the page is hidden',
                () => window.dispatchEvent(new Event('pagehide')),
            ],
        ])('stops when %s', (_, stop) => {
            popup.open(walletOrigin)
            stop()

            expect(vi.getTimerCount()).toBe(0)
        })
    })
})
