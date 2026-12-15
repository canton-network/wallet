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

            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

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
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                        origin: anotherExampleOrigin,
                    },
                    origin: anotherExampleOrigin,
                })
            )

            parentWindowManager.postMessage('message')

            expect(postMessageSpy).toHaveBeenCalledTimes(2)
        })

        it("should return false when asking for origin where a handshake wasn't established with", () => {
            expect(parentWindowManager.assert(falseOrigin)).toBe(false)
        })

        it('should successfully load origins from session storage', () => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )
            expect(sessionStorage.getItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK
            )
        })

        it('should successfully save new state of origins to session storage', () => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

            expect(sessionStorage.setItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                JSON.stringify([exampleOrigin])
            )
        })

        it('should send postMessage when origin is allowed', () => {
            const testMessage = { test: 'data' }

            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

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

            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )
            vi.advanceTimersByTime(10_000)

            expect(postMessage).not.toHaveBeenCalled()
            expect(logger.warn).not.toHaveBeenCalled()
        })

        it("should return false when asking for origin where a handshake wasn't established with", () => {
            expect(childWindowManager.assert(falseOrigin)).toBe(false)
        })

        it('should properly facilitate a handshake by responding to a message', () => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

            expect(postMessage).toHaveBeenCalledExactlyOnceWith(
                {
                    type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN_ACK,
                    origin: window.location.origin,
                },
                exampleOrigin
            )
        })

        it('should send postMessage when origin is allowed', () => {
            const testMessage = { test: 'data' }

            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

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
                window.dispatchEvent(
                    new MessageEvent('message', {
                        data: {
                            type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                            origin: exampleOrigin,
                        },
                        origin: exampleOrigin,
                    })
                )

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
                new MessageEvent('message', {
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
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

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

            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

            childWindowOriginManagerWithParentWindow.postMessage('some message')

            expect(parentWindow.postMessage).toHaveBeenCalled()
        })

        it('should successfully load origins from session storage', () => {
            expect(sessionStorage.getItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN
            )
        })

        it('should successfully save new state of origins to session storage', () => {
            window.dispatchEvent(
                new MessageEvent('message', {
                    data: {
                        type: WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                        origin: exampleOrigin,
                    },
                    origin: exampleOrigin,
                })
            )

            expect(sessionStorage.setItem).toHaveBeenCalledExactlyOnceWith(
                WalletEvent.SPLICE_WALLET_BROADCAST_ORIGIN,
                JSON.stringify([exampleOrigin])
            )
        })
    })
})
