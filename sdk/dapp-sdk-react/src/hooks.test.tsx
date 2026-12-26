// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { alice, bob, connectedStatus, fakeSdk } from './__tests__/fake-sdk.ts'
import { renderHook, settle } from './__tests__/render-hook.tsx'
import { useAccounts } from './useAccounts.ts'
import { useConnection } from './useConnection.ts'
import { useDappSdk } from './useDappSdk.ts'

describe('DappProvider', () => {
    it('initialises the SDK with the options', async () => {
        const fake = fakeSdk()
        const options = { enableSuggestedWallets: false }

        await renderHook(useConnection, {
            sdk: fake.sdk,
            options,
        })

        expect(fake.mocks.init).toHaveBeenCalledWith(options)
    })

    it('follows each event once under StrictMode, and not after unmount', async () => {
        const fake = fakeSdk()

        const { unmount } = await renderHook(useConnection, {
            sdk: fake.sdk,
            strict: true,
        })
        expect(fake.listenerCount('StatusChanged')).toBe(1)
        expect(fake.listenerCount('AccountsChanged')).toBe(1)

        await unmount()
        expect(fake.listenerCount('StatusChanged')).toBe(0)
        expect(fake.listenerCount('AccountsChanged')).toBe(0)
    })

    it('gives the hooks its SDK', async () => {
        const fake = fakeSdk()

        const { result } = await renderHook(useDappSdk, {
            sdk: fake.sdk,
        })

        expect(result.current).toBe(fake.sdk)
    })
})

describe('hooks outside a DappProvider', () => {
    it('throw', async () => {
        await expect(renderHook(useConnection)).rejects.toThrow(
            'dApp SDK hooks must be used within a DappProvider'
        )
    })
})

describe('useConnection', () => {
    it('is initialised and disconnected without a session', async () => {
        const fake = fakeSdk()

        const { result } = await renderHook(useConnection, {
            sdk: fake.sdk,
        })

        expect(result.current).toMatchObject({
            isInitialized: true,
            isConnected: false,
            status: undefined,
            error: undefined,
        })
    })

    it('connects and disconnects', async () => {
        const fake = fakeSdk()
        const { result } = await renderHook(useConnection, {
            sdk: fake.sdk,
        })

        fake.mocks.status.mockResolvedValue(connectedStatus)
        await settle(() => result.current.connect())
        expect(result.current.isConnected).toBe(true)
        expect(result.current.status).toBe(connectedStatus)

        await settle(() => result.current.disconnect())
        expect(result.current.isConnected).toBe(false)
    })

    it('shows the error of open()', async () => {
        const fake = fakeSdk()
        fake.mocks.open.mockRejectedValue(new Error('No popup'))
        const { result } = await renderHook(useConnection, {
            sdk: fake.sdk,
        })

        await settle(() => result.current.open())

        expect(fake.mocks.open).toHaveBeenCalled()
        expect(result.current.error?.message).toBe('No popup')
    })
})

describe('useAccounts', () => {
    it('lists the accounts of a restored session, and the primary one', async () => {
        const fake = fakeSdk()
        fake.restoreSession()

        const { result } = await renderHook(useAccounts, {
            sdk: fake.sdk,
        })

        expect(result.current.accounts).toEqual([alice, bob])
        expect(result.current.primaryAccount).toBe(alice)
    })

    it('has no primary account if the wallet marks none', async () => {
        const fake = fakeSdk()
        fake.restoreSession()
        fake.mocks.listAccounts.mockResolvedValue([bob])

        const { result } = await renderHook(useAccounts, {
            sdk: fake.sdk,
        })

        expect(result.current.primaryAccount).toBeUndefined()
    })

    it('follows accountsChanged, and lists the accounts again on refresh()', async () => {
        const fake = fakeSdk()
        fake.restoreSession()
        const { result } = await renderHook(useAccounts, {
            sdk: fake.sdk,
        })

        await settle(() => fake.emit('AccountsChanged', [bob]))
        expect(result.current.accounts).toEqual([bob])

        await settle(() => result.current.refresh())
        expect(result.current.accounts).toEqual([alice, bob])
    })
})
