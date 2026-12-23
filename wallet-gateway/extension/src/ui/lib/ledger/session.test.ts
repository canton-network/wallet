// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { DappSyncProvider } from '@canton-network/core-provider-dapp'
import type {
    NotificationHandler,
    RpcTransport,
} from '@canton-network/core-rpc-transport'
import type { RequestPayload } from '@canton-network/core-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createLedgerSession } from './session.ts'

const statusFor = (accessToken: string, networkId = 'canton:localnet') => ({
    provider: { id: 'browser:ext:test', providerType: 'browser' },
    connection: {
        isConnected: true,
        reason: 'OK',
        isNetworkConnected: true,
    },
    network: { networkId, ledgerApi: 'http://ledger', accessToken },
    session: { accessToken, userId: 'alice' },
})

const disconnected = {
    provider: { id: 'browser:ext:test', providerType: 'browser' },
    connection: {
        isConnected: false,
        reason: 'Locked',
        isNetworkConnected: false,
    },
}

/** The background as the transport sees it: answers and pushes events. */
function fakeWallet() {
    const handlers = new Set<NotificationHandler>()
    const wallet = {
        status: statusFor('token-1') as object,
        connected: true,
        /** Runs when `connect` is answered, before the page sees it. */
        onConnect: () => {},
        requests: [] as string[],
        push(method: string, params: unknown) {
            handlers.forEach((handler) => handler(method, params))
        },
    }
    const transport: RpcTransport = {
        submit: async ({ method }: RequestPayload) => {
            wallet.requests.push(method)
            if (method === 'connect') {
                wallet.onConnect()
                return {
                    result: wallet.connected
                        ? { isConnected: true, isNetworkConnected: true }
                        : {
                              isConnected: false,
                              reason: 'Unauthenticated',
                              isNetworkConnected: false,
                          },
                }
            }
            if (method === 'status') return { result: wallet.status }
            throw new Error(`unexpected ${method}`)
        },
        onNotification: (handler) => {
            handlers.add(handler)
            return () => handlers.delete(handler)
        },
    }
    return { wallet, provider: new DappSyncProvider(transport) }
}

describe('createLedgerSession', () => {
    let wallet: ReturnType<typeof fakeWallet>['wallet']
    let createSdk: ReturnType<
        typeof vi.fn<
            (provider: DappSyncProvider, token: string) => Promise<object>
        >
    >
    let session: ReturnType<typeof createLedgerSession<object>>

    beforeEach(() => {
        const fake = fakeWallet()
        wallet = fake.wallet
        createSdk = vi.fn(async (_, token) => ({ token }))
        session = createLedgerSession({ provider: fake.provider, createSdk })
    })

    it('connects once and builds the SDK with the session token', async () => {
        const [a, b] = await Promise.all([session.sdk(), session.sdk()])

        expect(a).toBe(b)
        expect(a).toEqual({ token: 'token-1' })
        expect(wallet.requests).toEqual(['connect', 'status'])
    })

    it('keeps the SDK through the statusChanged that connect sends', async () => {
        wallet.onConnect = () => wallet.push('statusChanged', wallet.status)

        const first = await session.sdk()
        wallet.push('statusChanged', wallet.status)

        await expect(session.sdk()).resolves.toBe(first)
        expect(createSdk).toHaveBeenCalledOnce()
    })

    it('reconnects after the session ended', async () => {
        const first = await session.sdk()
        wallet.push('statusChanged', disconnected)
        wallet.status = statusFor('token-2')

        const second = await session.sdk()

        expect(second).not.toBe(first)
        expect(second).toEqual({ token: 'token-2' })
        expect(wallet.requests.filter((m) => m === 'connect')).toHaveLength(2)
    })

    it.each([
        ['token', statusFor('token-2')],
        ['network', statusFor('token-1', 'canton:devnet')],
    ])('rebuilds the SDK for another %s', async (_, status) => {
        const first = await session.sdk()
        wallet.push('statusChanged', status)
        wallet.status = status

        await expect(session.sdk()).resolves.not.toBe(first)
    })

    it('rejects with the wallet’s reason when it doesn’t connect', async () => {
        wallet.connected = false

        await expect(session.sdk()).rejects.toThrow('Unauthenticated')
        expect(createSdk).not.toHaveBeenCalled()
    })

    it('builds again after a failed build', async () => {
        createSdk.mockRejectedValueOnce(new Error('ledger down'))

        await expect(session.sdk()).rejects.toThrow('ledger down')
        await expect(session.sdk()).resolves.toEqual({ token: 'token-1' })
    })

    it('keeps a newer SDK when an older build fails late', async () => {
        let failOld!: (error: Error) => void
        createSdk.mockImplementationOnce(
            () => new Promise((_, reject) => (failOld = reject))
        )
        const old = session.sdk()
        await vi.waitFor(() => expect(createSdk).toHaveBeenCalledOnce())
        wallet.push('statusChanged', disconnected)
        const newer = await session.sdk()

        failOld(new Error('stale'))
        await expect(old).rejects.toThrow('stale')

        await expect(session.sdk()).resolves.toBe(newer)
    })
})
