// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    CallbackTransport,
    jsonRpcResponse,
} from '@canton-network/core-rpc-transport'
import { WalletEvent } from '@canton-network/core-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeMockProvider } from '../__tests__/test-utils.ts'
import * as storage from '../storage.ts'
import { ExtensionAdapter } from './extension-adapter.ts'

describe('ExtensionAdapter', () => {
    beforeEach(() => {
        localStorage.clear()
    })

    afterEach(() => {
        vi.restoreAllMocks()
        vi.useRealTimers()
    })

    it('exposes configured wallet metadata', () => {
        const adapter = new ExtensionAdapter({
            providerId: 'browser:ext:my-wallet',
            name: 'My Extension',
            icon: 'data:image/png;base64,abc',
            description: 'Test extension',
            target: 'my-wallet',
        })

        expect(adapter.providerId).toBe('browser:ext:my-wallet')
        expect(adapter.getInfo()).toEqual({
            providerId: 'browser:ext:my-wallet',
            name: 'My Extension',
            type: 'browser',
            description: 'Test extension',
            icon: 'data:image/png;base64,abc',
        })
        expect(adapter.target).toBe('my-wallet')
    })

    it('uses defaults when config is omitted', () => {
        const adapter = new ExtensionAdapter()

        expect(adapter.providerId).toBe('browser')
        expect(adapter.getInfo().name).toBe('Browser Extension')
    })

    it('detects via the extension ready/ack handshake', async () => {
        vi.useFakeTimers()
        const postMessageSpy = vi.spyOn(window, 'postMessage')
        const adapter = new ExtensionAdapter({ target: 'ext-target' })

        const detectPromise = adapter.detect()

        expect(postMessageSpy).toHaveBeenCalledWith(
            {
                type: WalletEvent.SPLICE_WALLET_EXT_READY,
                target: 'ext-target',
            },
            '*'
        )

        window.dispatchEvent(
            new MessageEvent('message', {
                data: {
                    type: WalletEvent.SPLICE_WALLET_EXT_ACK,
                    target: 'ext-target',
                },
            })
        )

        await expect(detectPromise).resolves.toBe(true)
    })

    it('ignores ack messages for a different target', async () => {
        vi.useFakeTimers()
        const adapter = new ExtensionAdapter({ target: 'expected-target' })
        const detectPromise = adapter.detect()

        window.dispatchEvent(
            new MessageEvent('message', {
                data: {
                    type: WalletEvent.SPLICE_WALLET_EXT_ACK,
                    target: 'other-target',
                },
            })
        )

        await vi.advanceTimersByTimeAsync(2000)
        await expect(detectPromise).resolves.toBe(false)
    })

    it('restores a connected provider when kernel discovery matches', async () => {
        const adapter = new ExtensionAdapter({
            providerId: 'browser:ext:test',
        })
        const mockProvider = makeMockProvider()
        mockProvider.request.mockResolvedValue({
            provider: { id: 'browser:ext:test' },
            connection: {
                isConnected: true,
                isNetworkConnected: true,
            },
        })
        vi.spyOn(adapter, 'provider').mockReturnValue(mockProvider)

        storage.setKernelDiscovery({
            walletType: 'extension',
            providerId: 'browser:ext:test',
        })

        await expect(adapter.restore()).resolves.toBe(mockProvider)
        expect(mockProvider.request).toHaveBeenCalledWith({ method: 'connect' })
        expect(mockProvider.request).toHaveBeenCalledWith({ method: 'status' })
    })

    it('returns null when the provider is not connected', async () => {
        const adapter = new ExtensionAdapter()
        const mockProvider = makeMockProvider()
        mockProvider.request.mockResolvedValue({
            provider: { id: 'browser' },
            connection: {
                isConnected: false,
                isNetworkConnected: false,
            },
        })
        vi.spyOn(adapter, 'provider').mockReturnValue(mockProvider)

        await expect(adapter.restore()).resolves.toBeNull()
    })

    it('hands out one provider until teardown, which removes its window listener', () => {
        const removeEventListener = vi.spyOn(window, 'removeEventListener')
        const adapter = new ExtensionAdapter()
        const provider = adapter.provider()

        expect(adapter.provider()).toBe(provider)
        adapter.teardown()

        expect(removeEventListener).toHaveBeenCalledWith(
            'message',
            expect.any(Function)
        )
        expect(adapter.provider()).not.toBe(provider)
    })

    describe('with a transport', () => {
        const statusTransport = (isConnected: boolean) =>
            new CallbackTransport({
                request: async ({ id }) =>
                    jsonRpcResponse(id ?? null, {
                        result: { connection: { isConnected } },
                    }),
                subscribe: () => () => {},
            })

        it('counts as detected without asking the page', async () => {
            const postMessage = vi.spyOn(window, 'postMessage')

            await expect(
                new ExtensionAdapter({
                    transport: statusTransport(true),
                }).detect()
            ).resolves.toBe(true)
            expect(postMessage).not.toHaveBeenCalled()
        })

        it('hands out one provider on the transport', async () => {
            const transport = statusTransport(true)
            const subscribe = vi.spyOn(transport, 'onNotification')
            const adapter = new ExtensionAdapter({ transport })

            expect(adapter.provider()).toBe(adapter.provider())
            await expect(adapter.restore()).resolves.toBe(adapter.provider())
            expect(subscribe).toHaveBeenCalledOnce()
        })

        it('unsubscribes from the transport on teardown', () => {
            const unsubscribe = vi.fn()
            const transport = new CallbackTransport({
                request: async () => undefined,
                subscribe: () => unsubscribe,
            })
            const adapter = new ExtensionAdapter({ transport })
            const provider = adapter.provider()

            adapter.teardown()

            expect(unsubscribe).toHaveBeenCalledOnce()
            expect(adapter.provider()).not.toBe(provider)
        })

        it('restores nothing when the wallet is not connected', async () => {
            await expect(
                new ExtensionAdapter({
                    transport: statusTransport(false),
                }).restore()
            ).resolves.toBeNull()
        })
    })
})
