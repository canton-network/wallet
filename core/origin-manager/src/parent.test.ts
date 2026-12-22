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

import { ParentWindowOriginManager } from './parent.ts'

const { exampleOrigin, falseOrigin, sessionStorage } = vi.hoisted(() => {
    const exampleOrigin = 'http://example.com'
    const falseOrigin = 'http://false.origin.com'

    const sessionStorage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
    }
    // Mock sessionStorage
    Object.defineProperty(window, 'sessionStorage', {
        value: sessionStorage,
        writable: true,
        configurable: true,
    })

    return {
        exampleOrigin,
        falseOrigin,
        sessionStorage,
    }
})

/**
 * A message event with the given sender. `MessageEvent` only accepts a real
 * window as `source`, and the tests stub the parent window with a plain object.
 */
const messageFrom = (source: unknown, init: MessageEventInit) => {
    const event = new MessageEvent('message', init)
    Object.defineProperty(event, 'source', { value: source })
    return event
}

/** The acknowledgement a child window sends back to its parent. */
const ackFrom = (origin = exampleOrigin) =>
    messageFrom(null, {
        data: { type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK, origin },
        origin,
    })

/**
 * Completes a handshake the way the parent does it: posting to an untrusted
 * origin sends the handshake, and the child's ACK answers it. Clears the
 * `postMessage` calls this makes, so tests count only their own.
 */
const handshakeWith = (
    manager: ParentWindowOriginManager,
    origin = exampleOrigin
) => {
    manager.postMessage('handshake probe', origin)
    vi.advanceTimersToNextTimer()
    window.dispatchEvent(ackFrom(origin))
    vi.mocked(window.postMessage).mockClear()
}

describe('ParentWindowOriginManager', () => {
    let eventListenerSpy: Mock<Window['addEventListener']>
    let postMessageSpy: Mock<Window['postMessage']>
    let parentWindowManager: ParentWindowOriginManager

    beforeAll(() => {
        vi.useFakeTimers()
    })

    beforeEach(() => {
        vi.resetAllMocks()
        eventListenerSpy = vi.spyOn(window, 'addEventListener')
        postMessageSpy = vi.spyOn(window, 'postMessage')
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
        handshakeWith(parentWindowManager)
        handshakeWith(parentWindowManager, anotherExampleOrigin)

        parentWindowManager.postMessage('message')

        expect(postMessageSpy).toHaveBeenCalledTimes(2)
    })

    it('should ignore an ACK from an origin it sent no handshake to', () => {
        const logger = { ...console, info: vi.fn(), warn: vi.fn() }
        const manager = new ParentWindowOriginManager({ logger })

        window.dispatchEvent(ackFrom())

        expect(manager.assert(exampleOrigin)).toBe(false)
        expect(sessionStorage.setItem).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Ignoring a handshake sent by an untrusted window.',
            { origin: exampleOrigin }
        )
        manager.removeListener()
    })

    it('should only accept an ACK from the origin it is waiting for', () => {
        parentWindowManager.postMessage('some message', exampleOrigin)

        window.dispatchEvent(ackFrom(falseOrigin))

        expect(parentWindowManager.assert(falseOrigin)).toBe(false)
        expect(parentWindowManager.assert(exampleOrigin)).toBe(false)

        window.dispatchEvent(ackFrom())

        expect(parentWindowManager.assert(exampleOrigin)).toBe(true)
        expect(postMessageSpy).toHaveBeenLastCalledWith(
            'some message',
            exampleOrigin
        )
    })

    it('should stop expecting an ACK once the handshake completes', () => {
        // Drop polls earlier tests left running, so only this one counts.
        vi.clearAllTimers()
        handshakeWith(parentWindowManager)
        vi.advanceTimersByTime(5_000)

        // Polling stopped, so no further handshake is sent.
        expect(postMessageSpy).not.toHaveBeenCalled()
    })

    it("should return false when asking for origin where a handshake wasn't established with", () => {
        expect(parentWindowManager.assert(falseOrigin)).toBe(false)
    })

    it('should successfully load origins from session storage', () => {
        expect(sessionStorage.getItem).toHaveBeenCalledExactlyOnceWith(
            WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK
        )
    })

    it('should successfully save new state of origins to session storage', () => {
        handshakeWith(parentWindowManager)

        expect(sessionStorage.setItem).toHaveBeenCalledExactlyOnceWith(
            WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
            JSON.stringify([exampleOrigin])
        )
    })

    it('should send postMessage when origin is allowed', () => {
        const testMessage = { test: 'data' }

        handshakeWith(parentWindowManager)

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

    it('should not send to an opaque origin even when trusted', () => {
        // `location.origin` is 'null' on file: pages and in sandboxed
        // frames, and 'null' can't be named as a postMessage target.
        const logger = { ...console, info: vi.fn(), warn: vi.fn() }
        const opaqueManager = new ParentWindowOriginManager({
            logger,
            trustedOrigins: ['null'],
        })

        opaqueManager.postMessage('some message', 'null')

        expect(postMessageSpy).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            "Can't send the message as opaque origins are not supported.",
            { message: 'some message', origin: 'null' }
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
        handshakeWith(manager, falseOrigin)
        manager.postMessage('some message', exampleOrigin)

        expect(manager.assert(falseOrigin)).toBe(true)
        expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
            'some message',
            exampleOrigin
        )
        manager.removeListener()
    })
})
