// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
import { getLogger } from '@logtape/logtape'
import {
    describe,
    it,
    expect,
    vi,
    beforeEach,
    afterEach,
    type Mock,
    beforeAll,
} from 'vitest'

import { ChildWindowOriginManager } from './child.ts'

const { postMessage, exampleOrigin, falseOrigin, sessionStorage } = vi.hoisted(
    () => {
        const exampleOrigin = 'http://example.com'
        const falseOrigin = 'http://false.origin.com'

        const postMessage = vi.fn()
        const sessionStorage = {
            getItem: vi.fn(),
            setItem: vi.fn(),
        }
        const windowOpener = {
            postMessage,
            origin: exampleOrigin,
        }
        // Mock opener and sessionStorage
        Object.defineProperties(window, {
            opener: {
                value: windowOpener,
                writable: true,
                configurable: true,
            },
            sessionStorage: {
                value: sessionStorage,
                writable: true,
                configurable: true,
            },
        })

        return {
            postMessage,
            exampleOrigin,
            falseOrigin,
            sessionStorage,
        }
    }
)

/**
 * A message event with the given sender. `MessageEvent` only accepts a real
 * window as `source`, and the tests stub the parent window with a plain object.
 */
const messageFrom = (source: unknown, init: MessageEventInit) => {
    const event = new MessageEvent('message', init)
    Object.defineProperty(event, 'source', { value: source })
    return event
}

/** The handshake a parent window sends to its child, as sent by `source`. */
const handshakeFrom = (source: unknown, origin = exampleOrigin) =>
    messageFrom(source, {
        data: { type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN, origin },
        origin,
    })

describe('ChildWindowOriginManager', () => {
    let eventListenerSpy: Mock<Window['addEventListener']>
    let postMessageSpy: Mock<Window['postMessage']>
    let childWindowManager: ChildWindowOriginManager
    const logger = { ...getLogger('test'), info: vi.fn(), warn: vi.fn() }
    const authSuccessMessage = {
        type: WalletEvent.SPLICE_WALLET_IDP_AUTH_SUCCESS,
        token: 'token-abc',
        sessionId: 'session-xyz',
    }

    beforeAll(() => {
        vi.useFakeTimers()
    })

    beforeEach(() => {
        vi.resetAllMocks()
        eventListenerSpy = vi.spyOn(window, 'addEventListener')
        postMessageSpy = vi.spyOn(window, 'postMessage')
        childWindowManager = new ChildWindowOriginManager({ logger })
    })

    afterEach(() => {
        childWindowManager.removeListener()
    })

    it('should add event listener upon instantiation', () => {
        expect(eventListenerSpy).toHaveBeenCalledTimes(1)
    })

    it('should remove the listener and discard queued messages and their timeout', () => {
        const removeEventSpy = vi.spyOn(window, 'removeEventListener')

        childWindowManager.postMessage(authSuccessMessage)
        childWindowManager.removeListener()

        expect(removeEventSpy).toHaveBeenCalledOnce()

        window.dispatchEvent(handshakeFrom(window.opener))
        vi.advanceTimersByTime(10_000)

        expect(postMessage).not.toHaveBeenCalled()
        expect(logger.warn).not.toHaveBeenCalled()
    })

    it("should return false when asking for origin where a handshake wasn't established with", () => {
        expect(childWindowManager.assert(falseOrigin)).toBe(false)
    })

    it('should properly facilitate a handshake by responding to a message', () => {
        window.dispatchEvent(handshakeFrom(window.opener))

        expect(postMessage).toHaveBeenCalledExactlyOnceWith(
            {
                type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                origin: window.location.origin,
            },
            exampleOrigin
        )
    })

    it('should ignore a valid handshake sent by a window other than the parent', () => {
        const otherWindow = { postMessage: vi.fn() }
        const removeEventSpy = vi.spyOn(window, 'removeEventListener')
        childWindowManager.postMessage(authSuccessMessage)

        window.dispatchEvent(handshakeFrom(otherWindow, falseOrigin))

        expect(childWindowManager.assert(falseOrigin)).toBe(false)
        expect(sessionStorage.setItem).not.toHaveBeenCalled()
        expect(postMessage).not.toHaveBeenCalled()
        expect(otherWindow.postMessage).not.toHaveBeenCalled()
        expect(removeEventSpy).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Ignoring a handshake sent by an untrusted window from {origin}.',
            { origin: falseOrigin }
        )

        // The real parent can still complete the handshake afterwards.
        window.dispatchEvent(handshakeFrom(window.opener))

        expect(postMessage).toHaveBeenLastCalledWith(
            authSuccessMessage,
            exampleOrigin
        )
    })

    it('should ignore a handshake from a parent whose origin is not allowed', () => {
        childWindowManager.removeListener()
        childWindowManager = new ChildWindowOriginManager({
            logger,
            isOriginAllowed: (origin) => origin === falseOrigin,
        })
        childWindowManager.postMessage(authSuccessMessage)

        window.dispatchEvent(handshakeFrom(window.opener))

        expect(childWindowManager.assert(exampleOrigin)).toBe(false)
        expect(sessionStorage.setItem).not.toHaveBeenCalled()
        expect(postMessage).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Ignoring a handshake sent by an untrusted window from {origin}.',
            { origin: exampleOrigin }
        )
    })

    it('should complete a handshake from a parent whose origin is allowed', () => {
        childWindowManager.removeListener()
        childWindowManager = new ChildWindowOriginManager({
            logger,
            isOriginAllowed: (origin) => origin === exampleOrigin,
        })
        childWindowManager.postMessage(authSuccessMessage)

        window.dispatchEvent(handshakeFrom(window.opener))

        expect(childWindowManager.assert(exampleOrigin)).toBe(true)
        expect(postMessage).toHaveBeenLastCalledWith(
            authSuccessMessage,
            exampleOrigin
        )
    })

    it('should call the user handshake callback once, for the handshake it accepts', () => {
        childWindowManager.removeListener()
        const userHandshakeCallback = vi.fn()
        childWindowManager = new ChildWindowOriginManager({
            logger,
            userHandshakeCallback,
        })

        window.dispatchEvent(handshakeFrom({ postMessage: vi.fn() }))

        // A handshake from another window is ignored.
        expect(userHandshakeCallback).not.toHaveBeenCalled()

        window.dispatchEvent(handshakeFrom(window.opener))
        window.dispatchEvent(handshakeFrom(window.opener))

        expect(userHandshakeCallback).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ origin: exampleOrigin })
        )
    })

    it('should not listen for a handshake when there is no parent window', () => {
        const removeEventSpy = vi.spyOn(window, 'removeEventListener')
        const orphanManager = new ChildWindowOriginManager({
            logger,
            parentWindow: null,
        })

        expect(removeEventSpy).toHaveBeenCalledOnce()

        window.dispatchEvent(handshakeFrom(null))

        expect(orphanManager.assert(exampleOrigin)).toBe(false)

        orphanManager.postMessage(authSuccessMessage)

        // The warning must not leak the message contents. The shared manager
        // from `beforeEach` also warned about the sourceless handshake above.
        expect(logger.warn).toHaveBeenLastCalledWith(
            "Can't send a message since no window was specified.",
            { parentWindow: null, origin: undefined }
        )
    })

    it('should send to the parent once the handshake completed', () => {
        const testMessage = { test: 'data' }

        window.dispatchEvent(handshakeFrom(window.opener))

        vi.clearAllMocks()

        childWindowManager.postMessage(testMessage)

        expect(postMessage).toHaveBeenCalledExactlyOnceWith(
            testMessage,
            exampleOrigin
        )
    })

    it('should deliver queued message snapshots in order once the handshake completes', () => {
        const nextMessage = { test: 'next message' }
        childWindowManager.postMessage(authSuccessMessage)
        childWindowManager.postMessage(nextMessage)
        nextMessage.test = 'changed after sending'

        expect(postMessage).not.toHaveBeenCalled()

        const handshake = () =>
            window.dispatchEvent(handshakeFrom(window.opener))

        handshake()

        expect(postMessage.mock.calls).toEqual([
            [
                {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                    origin: window.location.origin,
                },
                exampleOrigin,
            ],
            [authSuccessMessage, exampleOrigin],
            [{ test: 'next message' }, exampleOrigin],
        ])

        handshake()
        vi.advanceTimersByTime(10_000)

        expect(postMessage).toHaveBeenCalledTimes(3)
        expect(logger.warn).not.toHaveBeenCalled()
    })

    it('should not deliver queued messages on an invalid handshake', () => {
        childWindowManager.postMessage(authSuccessMessage)

        window.dispatchEvent(
            messageFrom(window.opener, {
                data: {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                    origin: exampleOrigin,
                },
                origin: falseOrigin,
            })
        )

        expect(postMessage).not.toHaveBeenCalled()
    })

    it('should expire queued messages after the given handshakeTimeoutMs', () => {
        const customManager = new ChildWindowOriginManager({
            logger,
            handshakeTimeoutMs: 20_000,
        })
        customManager.postMessage(authSuccessMessage)

        vi.advanceTimersByTime(19_999)

        expect(logger.warn).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)

        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Timed out waiting for the parent handshake; discarding queued messages.'
        )
        customManager.removeListener()
    })

    it('should expire queued messages without replaying them on a late handshake', () => {
        childWindowManager.postMessage(authSuccessMessage)
        vi.advanceTimersByTime(9_999)

        expect(logger.warn).not.toHaveBeenCalled()

        vi.advanceTimersByTime(1)

        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Timed out waiting for the parent handshake; discarding queued messages.'
        )

        const nextMessage = { test: 'next message' }
        childWindowManager.postMessage(nextMessage)
        window.dispatchEvent(handshakeFrom(window.opener))

        expect(postMessage).toHaveBeenCalledTimes(2)
        expect(postMessage).toHaveBeenLastCalledWith(nextMessage, exampleOrigin)
    })

    it('should need a new handshake after a reload', () => {
        window.dispatchEvent(handshakeFrom(window.opener))
        childWindowManager.removeListener()
        vi.clearAllMocks()

        childWindowManager = new ChildWindowOriginManager({ logger })
        childWindowManager.postMessage(authSuccessMessage)

        expect(childWindowManager.assert(exampleOrigin)).toBe(false)
        expect(postMessage).not.toHaveBeenCalled()
    })

    it('should not send to an untrusted origin or log the message', () => {
        childWindowManager.postMessage(authSuccessMessage, falseOrigin)

        expect(postMessage).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            "Can't send the message as the origin {origin} is not trusted.",
            { origin: falseOrigin }
        )
    })

    it('should use provided parent window', () => {
        const parentWindow = {
            postMessage: vi.fn(),
            origin: exampleOrigin,
        } as unknown as Window
        const childWindowOriginManagerWithParentWindow =
            new ChildWindowOriginManager({ parentWindow })

        window.dispatchEvent(handshakeFrom(parentWindow))

        childWindowOriginManagerWithParentWindow.postMessage('some message')

        expect(parentWindow.postMessage).toHaveBeenCalled()
    })

    it('should not read or write session storage', () => {
        window.dispatchEvent(handshakeFrom(window.opener))

        expect(sessionStorage.getItem).not.toHaveBeenCalled()
        expect(sessionStorage.setItem).not.toHaveBeenCalled()
    })

    it('should not send to an opaque origin', () => {
        const opaqueManager = new ChildWindowOriginManager({
            logger,
            trustedOrigins: ['null'],
        })

        opaqueManager.postMessage(authSuccessMessage, 'null')

        expect(postMessage).not.toHaveBeenCalled()
        expect(postMessageSpy).not.toHaveBeenCalled()
        opaqueManager.removeListener()
    })
})
