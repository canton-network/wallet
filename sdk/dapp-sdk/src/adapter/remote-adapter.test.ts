// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { EventListener } from '@canton-network/core-splice-provider'
import { WalletEvent } from '@canton-network/core-types'
import type {
    PrepareExecuteParams,
    StatusEvent,
} from '@canton-network/core-wallet-dapp-rpc-client'
import { popup } from '@canton-network/core-wallet-ui-components'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as storage from '../storage.ts'
import { clearAllLocalState } from '../util.ts'
import { RemoteAdapter } from './remote-adapter.ts'

const RPC_URL = 'https://gateway.example.com'

const {
    mockDappAsyncProvider,
    mockController,
    DappAsyncProviderMock,
    dappSDKControllerMock,
} = vi.hoisted(() => {
    const listeners = new Map<string, EventListener<unknown>[]>()

    const mockDappAsyncProvider = {
        on: vi.fn((event: string, listener: EventListener<unknown>) => {
            const current = listeners.get(event) ?? []
            current.push(listener)
            listeners.set(event, current)
        }),
        emit: vi.fn((event: string, ...payload: unknown[]) => {
            for (const listener of listeners.get(event) ?? []) {
                listener(...payload)
            }
            return true
        }),
        removeListener: vi.fn(
            (event: string, listener: EventListener<unknown>) => {
                listeners.set(
                    event,
                    (listeners.get(event) ?? []).filter((l) => l !== listener)
                )
            }
        ),
        // only helpers for testing
        reset() {
            listeners.clear()
        },
        emitToListeners(event: string, ...payload: unknown[]) {
            for (const listener of listeners.get(event) ?? []) {
                listener(...payload)
            }
        },
    }

    const mockController = {
        status: vi.fn(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        isConnected: vi.fn(),
        ledgerApi: vi.fn(),
        prepareExecute: vi.fn(),
        listAccounts: vi.fn(),
        prepareExecuteAndWait: vi.fn(),
        getPrimaryAccount: vi.fn(),
        getActiveNetwork: vi.fn(),
        signMessage: vi.fn(),
    }

    class DappAsyncProviderMock {
        on = mockDappAsyncProvider.on
        emit = mockDappAsyncProvider.emit
        removeListener = mockDappAsyncProvider.removeListener
    }

    return {
        mockDappAsyncProvider,
        mockController,
        DappAsyncProviderMock,
        dappSDKControllerMock: vi.fn(() => mockController),
    }
})

vi.mock('@canton-network/core-provider-dapp', () => ({
    DappAsyncProvider: DappAsyncProviderMock,
}))

vi.mock('../sdk-controller.ts', () => ({
    dappSDKController: dappSDKControllerMock,
}))

vi.mock('../util.ts', () => ({
    clearAllLocalState: vi.fn(),
}))

vi.mock('@canton-network/core-wallet-ui-components', () => ({
    popup: {
        close: vi.fn(),
    },
}))

// A connected gateway session as reported by the wallet kernel: the payload a
// dapp gets from `status`/`statusChanged` once the user logged into the
// gateway at RPC_URL. Always a new copy, to avoid undesired mutations from
// other tests.
const kernelSession = (): StatusEvent => ({
    provider: {
        id: 'remote-gateway',
        providerType: 'remote',
        url: RPC_URL,
    },
    connection: {
        isConnected: true,
        isNetworkConnected: true,
    },
    session: {
        accessToken: 'test-token',
        userId: 'test-user',
    },
})

describe('RemoteAdapter', () => {
    // Shared instance built fresh per test. Safe to construct before each
    // test sets up its own storage state: the constructor only copies config,
    // storage is read lazily by provider() and restore().
    let adapter: RemoteAdapter

    beforeEach(() => {
        localStorage.clear()
        mockDappAsyncProvider.reset()
        vi.mocked(clearAllLocalState).mockClear()
        adapter = new RemoteAdapter({ name: 'Gateway', rpcUrl: RPC_URL })
        mockController.status.mockResolvedValue(kernelSession())
        mockController.connect.mockResolvedValue(kernelSession().connection)
        mockController.disconnect.mockResolvedValue(null)
        mockController.isConnected.mockResolvedValue(kernelSession().connection)
        mockController.listAccounts.mockResolvedValue([])
        mockController.prepareExecute.mockResolvedValue(null)
        mockController.prepareExecuteAndWait.mockResolvedValue({
            tx: { commandId: 'cmd-1', status: 'executed' },
        })
        mockController.signMessage.mockResolvedValue({ signature: 'sig' })
        mockController.ledgerApi.mockResolvedValue({ ok: true })
    })

    it('derives providerId from rpcUrl by default', () => {
        expect(adapter.providerId).toBe(`remote:${RPC_URL}`)
        expect(adapter.getInfo()).toEqual({
            providerId: `remote:${RPC_URL}`,
            name: 'Gateway',
            type: 'remote',
            description: undefined,
            icon: undefined,
            url: RPC_URL,
            reuseGlobalWalletPopup: true,
        })
    })

    it('always reports the gateway as available', async () => {
        await expect(adapter.detect()).resolves.toBe(true)
    })

    it('creates a mapped provider backed by DappAsyncProvider', async () => {
        storage.setKernelSession(kernelSession())

        const provider = adapter.provider()

        expect(dappSDKControllerMock).not.toHaveBeenCalled()

        await provider.request({ method: 'status' })

        expect(dappSDKControllerMock).toHaveBeenCalledTimes(1)
        expect(provider.request).toBeTypeOf('function')
    })

    it('routes RPC calls through dappSDKController', async () => {
        const provider = adapter.provider()

        mockController.status.mockResolvedValueOnce(kernelSession())
        await expect(provider.request({ method: 'status' })).resolves.toEqual(
            kernelSession()
        )

        mockController.connect.mockResolvedValueOnce(kernelSession().connection)
        await expect(provider.request({ method: 'connect' })).resolves.toEqual(
            kernelSession().connection
        )

        mockController.disconnect.mockResolvedValueOnce(null)
        await expect(
            provider.request({ method: 'disconnect' })
        ).resolves.toBeNull()

        mockController.listAccounts.mockResolvedValueOnce([])
        await expect(
            provider.request({ method: 'listAccounts' })
        ).resolves.toEqual([])

        const prepareExecuteParams: PrepareExecuteParams = { commands: [] }
        mockController.prepareExecute.mockResolvedValueOnce(null)
        await expect(
            provider.request({
                method: 'prepareExecute',
                params: prepareExecuteParams,
            })
        ).resolves.toBeNull()

        mockController.prepareExecuteAndWait.mockResolvedValueOnce({
            tx: { commandId: 'cmd-1', status: 'executed' },
        })
        await expect(
            provider.request({
                method: 'prepareExecuteAndWait',
                params: prepareExecuteParams,
            })
        ).resolves.toEqual({
            tx: { commandId: 'cmd-1', status: 'executed' },
        })

        mockController.signMessage.mockResolvedValueOnce({ signature: 'sig' })
        await expect(
            provider.request({
                method: 'signMessage',
                params: { message: 'hello' },
            })
        ).resolves.toEqual({ signature: 'sig' })

        mockController.ledgerApi.mockResolvedValueOnce({ ok: true })
        await expect(
            provider.request({
                method: 'ledgerApi',
                params: {
                    requestMethod: 'get',
                    resource: '/v2/state/active-contracts',
                },
            })
        ).resolves.toEqual({ ok: true })
    })

    it('forwards provider events to the remote provider', () => {
        const provider = adapter.provider()
        const listener = vi.fn<EventListener<StatusEvent>>()

        provider.on('statusChanged', listener)
        provider.emit('statusChanged', kernelSession())

        expect(mockDappAsyncProvider.on).toHaveBeenCalledWith(
            'statusChanged',
            listener
        )
        expect(mockDappAsyncProvider.emit).toHaveBeenCalledWith(
            'statusChanged',
            kernelSession()
        )
        expect(listener).toHaveBeenCalledWith(kernelSession())
    })

    it('persists kernel session when statusChanged includes a session', () => {
        adapter.provider()

        mockDappAsyncProvider.emitToListeners('statusChanged', kernelSession())

        expect(storage.getKernelSession()).toEqual(kernelSession())
    })

    it('clears local state when statusChanged reports a disconnect', () => {
        adapter.provider()

        mockDappAsyncProvider.emitToListeners('statusChanged', {
            provider: { id: 'remote-gateway' },
            connection: {
                isConnected: false,
                isNetworkConnected: false,
            },
        })

        expect(clearAllLocalState).toHaveBeenCalledWith({ closePopup: true })
    })

    it('ignores the status events of a torn down session', () => {
        adapter.provider()
        adapter.teardown()

        mockDappAsyncProvider.emitToListeners('statusChanged', kernelSession())
        mockDappAsyncProvider.emitToListeners('statusChanged', {
            provider: { id: 'remote-gateway' },
            connection: {
                isConnected: false,
                isNetworkConnected: false,
            },
        })

        expect(storage.getKernelSession()).toBeUndefined()
        expect(clearAllLocalState).not.toHaveBeenCalled()
    })

    it('clears local state when the wallet gateway logs out', () => {
        adapter.provider()

        window.dispatchEvent(
            new MessageEvent('message', {
                data: { type: WalletEvent.SPLICE_WALLET_LOGOUT },
            })
        )

        expect(clearAllLocalState).toHaveBeenCalledWith({ closePopup: true })
    })

    it('closes the popup on teardown', () => {
        adapter.teardown()

        expect(popup.close).toHaveBeenCalled()
    })

    describe('restore', () => {
        // When another wallet was picked, the adapter must not restore
        // anything, even with a kernel session stored.
        it('returns null when the stored discovery is not a remote wallet', async () => {
            storage.setKernelDiscovery({
                walletType: 'extension',
                providerId: 'browser:ext:test',
            })
            storage.setKernelSession(kernelSession())

            await expect(adapter.restore()).resolves.toBeNull()
        })

        it('returns null when discovery does not match this gateway', async () => {
            storage.setKernelDiscovery({
                walletType: 'remote',
                url: 'https://other.gateway.test',
            })
            storage.setKernelSession(kernelSession())

            await expect(adapter.restore()).resolves.toBeNull()
        })

        it('returns null when no kernel session is stored', async () => {
            storage.setKernelDiscovery({
                walletType: 'remote',
                url: RPC_URL,
            })

            await expect(adapter.restore()).resolves.toBeNull()
        })

        it('returns the provider when the stored session is still connected', async () => {
            storage.setKernelDiscovery({
                walletType: 'remote',
                url: RPC_URL,
            })
            storage.setKernelSession(kernelSession())

            const restored = await adapter.restore()

            expect(restored).not.toBeNull()
            expect(restored?.request).toBeTypeOf('function')
            expect(mockController.status).toHaveBeenCalled()
        })
    })
})
