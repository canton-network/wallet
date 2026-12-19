// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { StatusEvent } from '@canton-network/core-wallet-dapp-rpc-client'
import { expect, it, vi } from 'vitest'

import { WalletConnectAdapter } from '../../adapter/walletconnect-adapter.ts'
import { DappSDK } from '../../sdk.ts'

const { SignClientInit } = vi.hoisted(() => {
    const session = { topic: 'session-topic', namespaces: { canton: {} } }
    const connected = {
        provider: { id: 'wallet', providerType: 'mobile' },
        connection: { isConnected: true, isNetworkConnected: true },
    }
    const signClient = {
        connect: vi.fn().mockResolvedValue({
            uri: 'wc:test-uri',
            approval: vi.fn().mockResolvedValue(session),
        }),
        // The wallet answers over the relay, so not within the same task
        request: vi.fn(
            () =>
                new Promise((resolve) =>
                    setTimeout(() => resolve(connected), 10)
                )
        ),
        disconnect: vi.fn(),
        on: vi.fn(),
        session: { getAll: vi.fn().mockReturnValue([]) },
    }
    return { SignClientInit: vi.fn().mockResolvedValue(signClient) }
})

vi.mock('@walletconnect/sign-client', () => ({
    default: { init: SignClientInit },
}))

// Skips waiting for extension wallets to announce themselves
vi.mock('../../announce-discovery.ts', () => ({
    requestAnnouncedProviders: async () => [],
}))

const connected = expect.objectContaining({
    connection: { isConnected: true, isNetworkConnected: true },
})

const connectSdk = async () => {
    const adapter = WalletConnectAdapter.create({ projectId: 'test' })
    const sdk = new DappSDK({
        walletPicker: async () => ({
            providerId: adapter.providerId,
            name: adapter.name,
            type: adapter.type,
        }),
    })
    const statusListener = vi.fn<(event: StatusEvent) => void>()
    await sdk.onStatusChanged(statusListener)
    await sdk.init({ defaultAdapters: [adapter] })
    await sdk.connect()
    return { sdk, adapter, statusListener }
}

it('tells listeners added before connect() that a WalletConnect wallet connected', async () => {
    const { statusListener } = await connectSdk()

    expect(statusListener).toHaveBeenCalledWith(connected)
})

// The adapter keeps the events it gets without a listener for the next one
it('keeps a new session when the wallet ended the previous one late', async () => {
    const { sdk, adapter, statusListener } = await connectSdk()
    await sdk.disconnect()
    adapter.emit<StatusEvent>('statusChanged', {
        provider: { id: 'wallet', providerType: 'mobile' },
        connection: { isConnected: false, isNetworkConnected: false },
    })
    statusListener.mockClear()

    await sdk.connect()

    expect(statusListener).toHaveBeenCalledExactlyOnceWith(connected)
    expect(sdk.getConnectedProvider()).toBe(adapter)
})
