// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

import { handshakeFrom, TEST_ORIGIN } from './__tests__/handshake.ts'

const mock = vi.hoisted(() => ({
    setCurrentOrigin: vi.fn(),
    openerPostMessage: vi.fn(),
}))

vi.mock('./state-manager', () => ({
    stateManager: {
        currentOrigin: {
            get: () => undefined,
            set: mock.setCurrentOrigin,
        },
    },
}))

const opener = {
    postMessage: mock.openerPostMessage,
    origin: TEST_ORIGIN,
}

// Browser mode caches ES modules, so `vi.resetModules()` can't give each test a
// fresh `originManager`: import it once, with the opener stub already in place,
// and clean up after the whole file. The manager stops listening after its
// first handshake, so this file can only complete one handshake in total.
describe('origin', () => {
    const originalOpener = Object.getOwnPropertyDescriptor(window, 'opener')
    let registeredListenerTypes: string[] = []
    let originManager: (typeof import('./origin'))['originManager']

    beforeAll(async () => {
        // Origins trusted by other test files must not leak into this one.
        sessionStorage.removeItem(WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN)
        Object.defineProperty(window, 'opener', {
            value: opener,
            writable: true,
            configurable: true,
        })

        const addEventListenerSpy = vi.spyOn(window, 'addEventListener')
        ;({ originManager } = await import('./origin'))
        registeredListenerTypes = addEventListenerSpy.mock.calls.map(
            ([type]) => type
        )
        addEventListenerSpy.mockRestore()
    })

    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterAll(() => {
        originManager.removeListener()
        sessionStorage.removeItem(WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN)
        if (originalOpener) {
            Object.defineProperty(window, 'opener', originalOpener)
        } else {
            delete (window as { opener?: unknown }).opener
        }
    })

    it('should listen for the handshake on import', () => {
        expect(registeredListenerTypes).toContain('message')
    })

    it('should set the current origin once, after the handshake', () => {
        window.dispatchEvent(handshakeFrom(opener))

        expect(mock.setCurrentOrigin).toHaveBeenCalledExactlyOnceWith(
            TEST_ORIGIN
        )
        expect(mock.openerPostMessage).toHaveBeenCalledExactlyOnceWith(
            {
                type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                origin: window.location.origin,
            },
            TEST_ORIGIN
        )

        // The listener is one-shot: a repeated handshake changes nothing.
        window.dispatchEvent(handshakeFrom(opener))

        expect(mock.setCurrentOrigin).toHaveBeenCalledOnce()
        expect(mock.openerPostMessage).toHaveBeenCalledOnce()
    })
})
