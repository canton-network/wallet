// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
import {
    configureSync,
    getLogger,
    resetSync,
    type Logger,
    type LogRecord,
} from '@logtape/logtape'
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

    it('should trust an origin added after construction', () => {
        expect(parentWindowManager.assert(exampleOrigin)).toBe(false)

        parentWindowManager.trust(exampleOrigin)

        expect(parentWindowManager.assert(exampleOrigin)).toBe(true)
    })

    it.each(['', 'null'])(
        'should not trust %j after construction',
        (origin) => {
            parentWindowManager.trust(origin)

            expect(parentWindowManager.assert(origin)).toBe(false)
        }
    )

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

        expect(eventListenerSpy).toHaveBeenCalledTimes(1)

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
        const logger = { ...getLogger('test'), info: vi.fn(), warn: vi.fn() }
        const manager = new ParentWindowOriginManager({ logger })

        window.dispatchEvent(ackFrom())

        expect(manager.assert(exampleOrigin)).toBe(false)
        expect(sessionStorage.setItem).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'Ignoring a handshake sent by an untrusted window from {origin}.',
            { origin: exampleOrigin }
        )
        manager.removeListener()
    })

    it('should log to the core origin-manager category by default', () => {
        const records: LogRecord[] = []
        configureSync({
            sinks: { records: (record) => records.push(record) },
            loggers: [
                { category: ['core'], sinks: ['records'] },
                { category: ['logtape', 'meta'], sinks: [] },
            ],
        })

        try {
            // `parentWindowManager` is created without a logger.
            window.dispatchEvent(ackFrom())
        } finally {
            resetSync()
        }

        expect(records).toEqual([
            expect.objectContaining({
                category: ['core', 'origin-manager'],
                level: 'warning',
                properties: { origin: exampleOrigin },
            }),
        ])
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
        handshakeWith(parentWindowManager)
        vi.advanceTimersByTime(5_000)

        // Polling stopped, so no further handshake is sent.
        expect(postMessageSpy).not.toHaveBeenCalled()
    })

    it('should call the user handshake callback for every ACK it accepts', () => {
        const userHandshakeCallback = vi.fn()
        const manager = new ParentWindowOriginManager({
            userHandshakeCallback,
        })
        window.dispatchEvent(ackFrom())

        // An ACK it didn't ask for is ignored.
        expect(userHandshakeCallback).not.toHaveBeenCalled()

        handshakeWith(manager)
        window.dispatchEvent(ackFrom())

        expect(userHandshakeCallback).toHaveBeenCalledTimes(2)
        expect(userHandshakeCallback).toHaveBeenLastCalledWith(
            expect.objectContaining({ origin: exampleOrigin })
        )
        manager.removeListener()
    })

    it("should return false when asking for origin where a handshake wasn't established with", () => {
        expect(parentWindowManager.assert(falseOrigin)).toBe(false)
    })

    it('should not read or write session storage', () => {
        handshakeWith(parentWindowManager)

        expect(sessionStorage.getItem).not.toHaveBeenCalled()
        expect(sessionStorage.setItem).not.toHaveBeenCalled()
    })

    it('should need a new handshake after a reload', () => {
        handshakeWith(parentWindowManager)
        parentWindowManager.removeListener()

        parentWindowManager = new ParentWindowOriginManager()

        expect(parentWindowManager.assert(exampleOrigin)).toBe(false)
    })

    it('should ignore empty pre-trusted origins', () => {
        const manager = new ParentWindowOriginManager({
            trustedOrigins: ['', exampleOrigin],
        })

        manager.postMessage('some message')

        expect(manager.assert('')).toBe(false)
        expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
            'some message',
            exampleOrigin
        )
        manager.removeListener()
    })

    it('should send to an origin once it completed a handshake', () => {
        const testMessage = { test: 'data' }

        handshakeWith(parentWindowManager)

        parentWindowManager.postMessage(testMessage, exampleOrigin)

        expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
            testMessage,
            exampleOrigin
        )
    })

    it('should not send to an origin that has not completed a handshake', () => {
        const testMessage = { test: 'data' }

        parentWindowManager.postMessage(testMessage, falseOrigin)

        expect(postMessageSpy).not.toHaveBeenCalled()
    })

    it('should not send to an opaque origin even when trusted', () => {
        // `location.origin` is 'null' on file: pages and in sandboxed
        // frames, and 'null' can't be named as a postMessage target.
        const logger = { ...getLogger('test'), info: vi.fn(), warn: vi.fn() }
        const opaqueManager = new ParentWindowOriginManager({
            logger,
            trustedOrigins: ['null'],
        })

        opaqueManager.postMessage('some message', 'null')

        expect(postMessageSpy).not.toHaveBeenCalled()
        // The warning must not leak the message contents.
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            "Can't send the message to {origin} as opaque origins are not supported.",
            { origin: 'null' }
        )
        opaqueManager.removeListener()
    })

    it('should skip a message when no origin is given and none is trusted, without logging it', () => {
        const logger = { ...getLogger('test'), info: vi.fn(), warn: vi.fn() }
        const manager = new ParentWindowOriginManager({ logger })

        manager.postMessage('some message')

        expect(postMessageSpy).not.toHaveBeenCalled()
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            'No origin given and no origin trusted to post the message, skipping...'
        )
        manager.removeListener()
    })

    describe('polling', () => {
        let logger: Logger & { warn: Mock; info: Mock }
        let manager: ParentWindowOriginManager

        const handshake = {
            type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
            origin: window.location.origin,
        }

        beforeEach(() => {
            // A fresh logger, so each test counts only its own warnings.
            logger = { ...getLogger('test'), info: vi.fn(), warn: vi.fn() }
            manager = new ParentWindowOriginManager({ logger })
        })

        afterEach(() => {
            manager.removeListener()
        })

        it('should send the handshake every 500 ms until the origin ACKs', () => {
            manager.postMessage('some message', exampleOrigin)

            vi.advanceTimersByTime(1_500)

            expect(postMessageSpy).toHaveBeenCalledTimes(3)
            expect(postMessageSpy).toHaveBeenCalledWith(
                handshake,
                exampleOrigin
            )
        })

        it('should send queued messages before calling userHandshakeCallback', () => {
            const customManager = new ParentWindowOriginManager({
                logger,
                userHandshakeCallback: () =>
                    customManager.postMessage('from callback', exampleOrigin),
            })
            customManager.postMessage('first', exampleOrigin)
            customManager.postMessage('second', exampleOrigin)

            window.dispatchEvent(ackFrom())

            expect(postMessageSpy.mock.calls).toEqual([
                ['first', exampleOrigin],
                ['second', exampleOrigin],
                ['from callback', exampleOrigin],
            ])
            customManager.removeListener()
        })

        it('should keep the queue of an origin when another one ACKs', () => {
            manager.postMessage('for example', exampleOrigin)
            manager.postMessage('for other', falseOrigin)

            window.dispatchEvent(ackFrom(falseOrigin))

            expect(postMessageSpy.mock.calls).toEqual([
                ['for other', falseOrigin],
            ])
            expect(logger.warn).not.toHaveBeenCalled()

            window.dispatchEvent(ackFrom())

            expect(postMessageSpy).toHaveBeenLastCalledWith(
                'for example',
                exampleOrigin
            )
            expect(postMessageSpy).toHaveBeenCalledTimes(2)
        })

        it('should not start polling when the message cannot be cloned', () => {
            expect(() => manager.postMessage(() => {}, exampleOrigin)).toThrow()

            vi.advanceTimersByTime(10_000)

            expect(postMessageSpy).not.toHaveBeenCalled()
            expect(logger.warn).not.toHaveBeenCalled()
        })

        it('should time out after the given handshakeTimeoutMs', () => {
            const customManager = new ParentWindowOriginManager({
                logger,
                handshakeTimeoutMs: 2_000,
            })
            customManager.postMessage('some message', exampleOrigin)

            vi.advanceTimersByTime(1_999)

            expect(logger.warn).not.toHaveBeenCalled()

            vi.advanceTimersByTime(1)

            expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Polling {origin} timed out!',
                { origin: exampleOrigin }
            )
            customManager.removeListener()
        })

        it('should stop polling and warn once the handshake times out', () => {
            manager.postMessage('some message', exampleOrigin)

            vi.advanceTimersByTime(9_999)

            expect(logger.warn).not.toHaveBeenCalled()

            vi.advanceTimersByTime(1)
            const handshakesSent = postMessageSpy.mock.calls.length
            vi.advanceTimersByTime(5_000)

            expect(postMessageSpy).toHaveBeenCalledTimes(handshakesSent)
            expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Polling {origin} timed out!',
                { origin: exampleOrigin }
            )
        })

        it('should poll an origin again after its handshake timed out', () => {
            manager.postMessage('some message', exampleOrigin)
            vi.advanceTimersByTime(10_000)
            postMessageSpy.mockClear()

            manager.postMessage('next message', exampleOrigin)
            vi.advanceTimersByTime(500)

            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                handshake,
                exampleOrigin
            )
        })

        it('should queue messages for an origin it is already polling and deliver them in order', () => {
            const nextMessage = { test: 'next message' }
            manager.postMessage('some message', exampleOrigin)
            manager.postMessage(nextMessage, exampleOrigin)
            nextMessage.test = 'changed after sending'

            // One poll: a single handshake per interval.
            vi.advanceTimersByTime(500)
            expect(postMessageSpy).toHaveBeenCalledOnce()
            postMessageSpy.mockClear()

            window.dispatchEvent(ackFrom())

            expect(postMessageSpy.mock.calls).toEqual([
                ['some message', exampleOrigin],
                [{ test: 'next message' }, exampleOrigin],
            ])
            expect(logger.warn).not.toHaveBeenCalled()

            // The queue is delivered once: a repeated ACK sends nothing.
            postMessageSpy.mockClear()
            window.dispatchEvent(ackFrom())

            expect(postMessageSpy).not.toHaveBeenCalled()
        })

        it('should drop every queued message when the handshake times out', () => {
            manager.postMessage('some message', exampleOrigin)
            manager.postMessage('next message', exampleOrigin)
            vi.advanceTimersByTime(10_000)
            postMessageSpy.mockClear()

            window.dispatchEvent(ackFrom())

            expect(postMessageSpy).not.toHaveBeenCalled()
        })

        it('should not time out once the origin has ACKed', () => {
            manager.postMessage('some message', exampleOrigin)
            vi.advanceTimersByTime(500)
            window.dispatchEvent(ackFrom())
            postMessageSpy.mockClear()

            vi.advanceTimersByTime(10_000)

            expect(postMessageSpy).not.toHaveBeenCalled()
            expect(logger.warn).not.toHaveBeenCalled()
        })

        it('should ignore a late ACK once the handshake timed out', () => {
            manager.postMessage('some message', exampleOrigin)
            vi.advanceTimersByTime(10_000)
            postMessageSpy.mockClear()
            logger.warn.mockClear()

            window.dispatchEvent(ackFrom())

            expect(manager.assert(exampleOrigin)).toBe(false)
            expect(postMessageSpy).not.toHaveBeenCalled()
            expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
                'Ignoring a handshake sent by an untrusted window from {origin}.',
                { origin: exampleOrigin }
            )
        })

        it('should drop pending messages when the listener is removed', () => {
            const removeEventSpy = vi.spyOn(window, 'removeEventListener')
            manager.postMessage('some message', exampleOrigin)

            manager.removeListener()
            window.dispatchEvent(ackFrom())

            expect(removeEventSpy).toHaveBeenCalledTimes(1)
            expect(manager.assert(exampleOrigin)).toBe(false)
            expect(postMessageSpy).not.toHaveBeenCalled()
            expect(logger.warn).not.toHaveBeenCalled()
        })

        it('should stop polling every origin when the listener is removed', () => {
            manager.postMessage('some message', exampleOrigin)
            manager.postMessage('some message', falseOrigin)

            manager.removeListener()
            vi.advanceTimersByTime(10_000)

            expect(postMessageSpy).not.toHaveBeenCalled()
            expect(logger.warn).not.toHaveBeenCalled()
        })
    })

    it('should not poll an opaque origin it was not told to trust', () => {
        // A handshake can't name 'null', so polling could never succeed.
        const logger = { ...getLogger('test'), info: vi.fn(), warn: vi.fn() }
        const manager = new ParentWindowOriginManager({ logger })
        manager.postMessage('some message', 'null')
        vi.advanceTimersByTime(5_000)

        // Only the two managers' own handshake listeners, no polling one.
        expect(eventListenerSpy).toHaveBeenCalledTimes(2)
        expect(postMessageSpy).not.toHaveBeenCalled()
        // The warning must not leak the message contents.
        expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
            "Can't send the message as an opaque origin can't complete a handshake."
        )
        manager.removeListener()
    })

    describe('connect', () => {
        it('should complete a handshake without sending a message', () => {
            parentWindowManager.connect(exampleOrigin)
            parentWindowManager.connect(exampleOrigin)
            vi.advanceTimersByTime(500)

            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                    origin: window.location.origin,
                },
                exampleOrigin
            )

            window.dispatchEvent(ackFrom())
            vi.advanceTimersByTime(10_000)

            expect(parentWindowManager.assert(exampleOrigin)).toBe(true)
            expect(postMessageSpy).toHaveBeenCalledOnce()
        })

        it('should send messages posted while connecting after the ACK', () => {
            parentWindowManager.connect(exampleOrigin)
            parentWindowManager.postMessage('some message', exampleOrigin)
            expect(postMessageSpy).not.toHaveBeenCalled()

            window.dispatchEvent(ackFrom())

            expect(postMessageSpy).toHaveBeenCalledExactlyOnceWith(
                'some message',
                exampleOrigin
            )
        })

        it.each(['', 'null'])('should not poll %j', (origin) => {
            parentWindowManager.connect(origin)
            vi.advanceTimersByTime(10_000)

            expect(postMessageSpy).not.toHaveBeenCalled()
        })

        it('should not poll an origin that is already trusted', () => {
            parentWindowManager.trust(exampleOrigin)
            parentWindowManager.connect(exampleOrigin)
            vi.advanceTimersByTime(10_000)

            expect(postMessageSpy).not.toHaveBeenCalled()
        })
    })

    describe('with a child window', () => {
        const childWindow = { postMessage: vi.fn() }
        let manager: ParentWindowOriginManager

        const ackFromWindow = (source: unknown) =>
            messageFrom(source, {
                data: {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                    origin: exampleOrigin,
                },
                origin: exampleOrigin,
            })

        beforeEach(() => {
            manager = new ParentWindowOriginManager({
                childWindow: childWindow as unknown as Window,
            })
        })

        afterEach(() => {
            manager.removeListener()
        })

        it('should post the handshake and messages to the child window', () => {
            manager.postMessage('some message', exampleOrigin)
            vi.advanceTimersByTime(500)
            window.dispatchEvent(ackFromWindow(childWindow))

            expect(childWindow.postMessage.mock.calls).toEqual([
                [
                    {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: window.location.origin,
                    },
                    exampleOrigin,
                ],
                ['some message', exampleOrigin],
            ])
            expect(postMessageSpy).not.toHaveBeenCalled()
        })

        it('should ignore an ACK from another window', () => {
            manager.connect(exampleOrigin)

            window.dispatchEvent(ackFromWindow(window))
            expect(manager.assert(exampleOrigin)).toBe(false)

            window.dispatchEvent(ackFromWindow(childWindow))
            expect(manager.assert(exampleOrigin)).toBe(true)
        })
    })
})
