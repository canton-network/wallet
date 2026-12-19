// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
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

import {
    ParentWindowOriginManager,
    ChildWindowOriginManager,
} from './manager.ts'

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

/** The acknowledgement a child window sends back to its parent. */
const ackFrom = (origin = exampleOrigin) =>
    messageFrom(null, {
        data: { type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK, origin },
        origin,
    })

describe('manager', () => {
    let eventListenerSpy: Mock<Window['addEventListener']>
    let postMessageSpy: Mock<Window['postMessage']>

    beforeAll(() => {
        vi.useFakeTimers()
    })

    beforeEach(() => {
        vi.resetAllMocks()
        eventListenerSpy = vi.spyOn(window, 'addEventListener')
        postMessageSpy = vi.spyOn(window, 'postMessage')
    })

    describe('ParentWindowOriginManager', () => {
        let parentWindowManager: ParentWindowOriginManager

        beforeEach(() => {
            parentWindowManager = new ParentWindowOriginManager()
        })

        afterEach(() => {
            parentWindowManager.removeListener()
        })

        it('should add event listener upon instantiation', () => {
            expect(eventListenerSpy).toHaveBeenCalledTimes(1)
        })

        it('should remove event listener', () => {
            const removeEventSpy = vi.spyOn(window, 'removeEventListener')

            parentWindowManager.removeListener()

            expect(removeEventSpy).toHaveBeenCalledOnce()
        })

        it('should post directly to pre-trusted origins without a handshake', () => {
            const trustedManager = new ParentWindowOriginManager({
                trustedOrigins: [exampleOrigin],
            })

            trustedManager.postMessage('some message', exampleOrigin)

            expect(trustedManager.assert(exampleOrigin)).toBe(true)
            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                'some message',
                exampleOrigin
            )
            trustedManager.removeListener()
        })

        it('should poll message when calling postMessage for the first time', () => {
            parentWindowManager.postMessage('some message', exampleOrigin)

            expect(eventListenerSpy).toHaveBeenCalledTimes(2)

            vi.advanceTimersToNextTimer()

            expect(postMessageSpy).toHaveBeenCalledTimes(1)

            window.dispatchEvent(ackFrom())

            vi.advanceTimersToNextTimer()
            expect(postMessageSpy).toHaveBeenNthCalledWith(
                1,
                {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                    origin: window.location.origin,
                },
                exampleOrigin
            )

            expect(parentWindowManager.assert(exampleOrigin)).toBe(true)
        })

        it('should call postMessage for all origins if none were specified', () => {
            const anotherExampleOrigin = 'http://another.example.com'
            window.dispatchEvent(ackFrom())

            window.dispatchEvent(ackFrom(anotherExampleOrigin))

            parentWindowManager.postMessage('message')

            expect(postMessageSpy).toHaveBeenCalledTimes(2)
        })

        it("should return false when asking for origin where a handshake wasn't established with", () => {
            expect(parentWindowManager.assert(falseOrigin)).toBe(false)
        })

        it('should successfully load origins from session storage', () => {
            window.dispatchEvent(ackFrom())
            expect(sessionStorage.getItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK
            )
        })

        it('should successfully save new state of origins to session storage', () => {
            window.dispatchEvent(ackFrom())

            expect(sessionStorage.setItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                JSON.stringify([exampleOrigin])
            )
        })

        it('should send postMessage when origin is allowed', () => {
            const testMessage = { test: 'data' }

            window.dispatchEvent(ackFrom())

            vi.clearAllMocks()
            postMessageSpy = vi.spyOn(window, 'postMessage')

            parentWindowManager.postMessage(testMessage, exampleOrigin)

            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                testMessage,
                exampleOrigin
            )
        })

        it('should not send postMessage when origin is not allowed', () => {
            const testMessage = { test: 'data' }

            parentWindowManager.postMessage(testMessage, falseOrigin)

            expect(postMessageSpy).not.toHaveBeenCalled()
        })

        it('should reach a trusted opaque origin on its own window', () => {
            // `location.origin` is 'null' on file: pages and in sandboxed
            // frames, and 'null' can't be named as a postMessage target.
            const opaqueManager = new ParentWindowOriginManager({
                trustedOrigins: ['null'],
            })

            opaqueManager.postMessage('some message', 'null')

            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                'some message',
                '*'
            )
            opaqueManager.removeListener()
        })

        it('should not poll an opaque origin it was not told to trust', () => {
            // A handshake can't name 'null', so polling could never succeed.
            // Drop polls earlier tests left running, so only this one counts.
            vi.clearAllTimers()
            parentWindowManager.postMessage('some message', 'null')
            vi.advanceTimersByTime(5_000)

            expect(eventListenerSpy).toHaveBeenCalledTimes(1)
            expect(postMessageSpy).not.toHaveBeenCalled()
        })

        it('should start without saved origins when session storage holds malformed data', () => {
            sessionStorage.getItem.mockReturnValueOnce('{not json')

            const manager = new ParentWindowOriginManager()

            expect(manager.assert(exampleOrigin)).toBe(false)
            manager.removeListener()
        })

        it('should keep working when session storage is blocked', () => {
            sessionStorage.getItem.mockImplementationOnce(() => {
                throw new DOMException('Access is denied', 'SecurityError')
            })
            sessionStorage.setItem.mockImplementation(() => {
                throw new DOMException('Access is denied', 'SecurityError')
            })

            const manager = new ParentWindowOriginManager({
                trustedOrigins: [exampleOrigin],
            })
            window.dispatchEvent(ackFrom(falseOrigin))
            manager.postMessage('some message', exampleOrigin)

            expect(manager.assert(falseOrigin)).toBe(true)
            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                'some message',
                exampleOrigin
            )
            manager.removeListener()
        })
    })

    describe('ChildWindowOriginManager', () => {
        let childWindowManager: ChildWindowOriginManager
        const logger = { ...console, info: vi.fn(), warn: vi.fn() }
        const authSuccessMessage = {
            type: WalletEvent.SPLICE_WALLET_IDP_AUTH_SUCCESS,
            token: 'token-abc',
            sessionId: 'session-xyz',
        }

        beforeEach(() => {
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
                'Ignoring a handshake sent by an untrusted window.',
                { origin: falseOrigin }
            )

            // The real parent can still complete the handshake afterwards.
            window.dispatchEvent(handshakeFrom(window.opener))

            expect(postMessage).toHaveBeenLastCalledWith(
                authSuccessMessage,
                exampleOrigin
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
        })

        it('should send postMessage when origin is allowed', () => {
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
            expect(postMessage).toHaveBeenLastCalledWith(
                nextMessage,
                exampleOrigin
            )
        })

        it('should send immediately to origins restored from session storage', () => {
            childWindowManager.removeListener()
            sessionStorage.getItem.mockReturnValueOnce(
                JSON.stringify([exampleOrigin])
            )
            childWindowManager = new ChildWindowOriginManager({ logger })

            childWindowManager.postMessage(authSuccessMessage)

            expect(postMessage).toHaveBeenCalledExactlyOnceWith(
                authSuccessMessage,
                exampleOrigin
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

        it('should successfully load origins from session storage', () => {
            expect(sessionStorage.getItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN
            )
        })

        it('should successfully save new state of origins to session storage', () => {
            window.dispatchEvent(handshakeFrom(window.opener))

            expect(sessionStorage.setItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                JSON.stringify([exampleOrigin])
            )
        })

        it('should not send to an opaque origin in another window', () => {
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
})
