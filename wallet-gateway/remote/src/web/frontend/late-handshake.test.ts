// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { handshakeFrom } from './__tests__/handshake.ts'
import { ORIGIN_HANDSHAKE_TIMEOUT_MS } from './constants.ts'
import { StateManager } from './state-manager.ts'

const GATEWAY_TOKEN = 'gateway-token'
const UNKNOWN_ORIGIN = 'https://unknown.example'

vi.mock('./navigation.ts', () => ({ setLocationHref: vi.fn() }))
vi.mock('./rpc-client.ts', () => {
    const client = {
        request: vi.fn().mockResolvedValue({ sessions: [{ id: 'session' }] }),
    }
    return {
        createUserClient: vi.fn().mockResolvedValue(client),
        createUserClientWithoutAutoLogout: vi.fn().mockResolvedValue(client),
        attemptRemoveSession: vi.fn(),
        markSessionVerified: vi.fn(),
    }
})

// Uses the real state and origin managers, as the leak this guards against
// needs both. The origin manager accepts a single handshake per import, so
// this file can only hold one scenario.
describe('late origin handshake', () => {
    const originalOpener = Object.getOwnPropertyDescriptor(window, 'opener')
    const opener = { closed: false, postMessage: vi.fn() }

    beforeAll(async () => {
        localStorage.clear()
        sessionStorage.clear()
        Object.defineProperty(window, 'opener', {
            value: opener,
            writable: true,
            configurable: true,
        })

        // The user logged in to the gateway directly, in another tab.
        const otherTab = new StateManager()
        await otherTab.accessToken.set(GATEWAY_TOKEN, window.origin)
        otherTab.networkId.set('network', window.origin)
        otherTab.expirationDate.set(
            new Date(Date.now() + 60 * 60 * 1000).toISOString(),
            window.origin
        )
    })

    afterAll(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
        localStorage.clear()
        sessionStorage.clear()
        if (originalOpener) {
            Object.defineProperty(window, 'opener', originalOpener)
        } else {
            delete (window as { opener?: unknown }).opener
        }
    })

    it("does not send the gateway's own session to the opener", async () => {
        const { UserUIAuthRedirect } = await import('./index.ts')
        vi.useFakeTimers({
            toFake: [
                'setTimeout',
                'clearTimeout',
                'setInterval',
                'clearInterval',
            ],
        })
        // Decrypting the token doesn't use timers, so let real tasks run too.
        const advance = async (ms: number) => {
            for (let elapsed = 0; elapsed < ms; elapsed += 100) {
                await vi.advanceTimersByTimeAsync(100)
                await new Promise((resolve) => {
                    const { port1, port2 } = new MessageChannel()
                    port1.onmessage = resolve
                    port2.postMessage(undefined)
                })
            }
        }

        const redirect = new UserUIAuthRedirect()
        document.body.append(redirect)
        // Long enough for a second wait, in case a failed one is retried.
        await advance(2 * ORIGIN_HANDSHAKE_TIMEOUT_MS + 1_000)
        window.dispatchEvent(handshakeFrom(opener, UNKNOWN_ORIGIN))
        await advance(1_000)
        redirect.remove()

        // The handshake itself still completes, but nothing follows it.
        expect(opener.postMessage.mock.calls).toEqual([
            [
                {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                    origin: window.location.origin,
                },
                UNKNOWN_ORIGIN,
            ],
        ])
    })
})
