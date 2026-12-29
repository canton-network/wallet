// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import {
    alice,
    bob,
    connectedStatus,
    deferred,
    disconnectedStatus,
    fakeSdk,
    flush,
} from './__tests__/fake-sdk.ts'
import { createDappStore } from './store.ts'

async function startedStore(fake = fakeSdk()) {
    const store = createDappStore(fake.sdk)
    const stop = store.start()
    await flush()
    return { fake, store, stop }
}

describe('createDappStore', () => {
    describe('start', () => {
        it('passes the options to init()', async () => {
            const fake = fakeSdk()
            const options = { enableSuggestedWallets: false }

            createDappStore(fake.sdk).start(options)

            expect(fake.mocks.init).toHaveBeenCalledWith(options)
        })

        it('is initialised and disconnected without a session to restore', async () => {
            const { store } = await startedStore()

            expect(store.getState()).toEqual({
                isInitialized: true,
                status: undefined,
                accounts: [],
                error: undefined,
            })
        })

        it('treats a structural unauthorized error as no session', async () => {
            const fake = fakeSdk()
            fake.mocks.status.mockRejectedValue({ code: 4100 })
            const { store } = await startedStore(fake)
            expect(store.getState()).toMatchObject({
                isInitialized: true,
                status: undefined,
                error: undefined,
            })
        })

        it('does not swallow a string-valued unauthorized code', async () => {
            const fake = fakeSdk()
            const error = Object.assign(new Error('Invalid code'), {
                code: '4100',
            })
            fake.mocks.status.mockRejectedValue(error)
            const { store } = await startedStore(fake)
            expect(store.getState().error).toBe(error)
        })

        it('reads the status and accounts of a restored session', async () => {
            const fake = fakeSdk()
            fake.restoreSession()

            const { store } = await startedStore(fake)

            expect(store.getState()).toMatchObject({
                isInitialized: true,
                status: connectedStatus,
                accounts: [alice, bob],
            })
        })

        it('keeps any other start-up error', async () => {
            const fake = fakeSdk()
            fake.mocks.init.mockRejectedValue(new Error('No adapters'))

            const { store } = await startedStore(fake)

            expect(store.getState().isInitialized).toBe(true)
            expect(store.getState().error?.message).toBe('No adapters')
        })

        it('ignores a start-up that finishes after stop()', async () => {
            const fake = fakeSdk()
            const init = deferred<void>()
            fake.mocks.init.mockReturnValue(init.promise)
            fake.restoreSession()
            const store = createDappStore(fake.sdk)

            store.start()()
            init.resolve()
            await flush()

            expect(store.getState().isInitialized).toBe(false)
            expect(store.getState().status).toBeUndefined()
        })

        it('stops following the events on stop()', async () => {
            const { fake, stop } = await startedStore()
            expect(fake.listenerCount('StatusChanged')).toBe(1)
            expect(fake.listenerCount('Connected')).toBe(1)
            expect(fake.listenerCount('AccountsChanged')).toBe(1)

            stop()

            expect(fake.listenerCount('StatusChanged')).toBe(0)
            expect(fake.listenerCount('Connected')).toBe(0)
            expect(fake.listenerCount('AccountsChanged')).toBe(0)
        })
    })

    it('notifies subscribers until they unsubscribe', async () => {
        const store = createDappStore(fakeSdk().sdk)
        let calls = 0
        const unsubscribe = store.subscribe(() => calls++)

        await store.open()
        await store.refreshAccounts()
        const afterRefresh = calls
        unsubscribe()
        await store.refreshAccounts()

        expect(afterRefresh).toBeGreaterThan(0)
        expect(calls).toBe(afterRefresh)
    })

    describe('connect', () => {
        it('reads the status and accounts of the new session', async () => {
            const { fake, store } = await startedStore()
            fake.mocks.status.mockResolvedValue(connectedStatus)

            await store.connect()
            await flush()

            expect(store.getState()).toMatchObject({
                status: connectedStatus,
                accounts: [alice, bob],
                error: undefined,
            })
        })

        it('keeps the error, and clears it on the next attempt', async () => {
            const { fake, store } = await startedStore()
            fake.mocks.connect.mockRejectedValueOnce(new Error('Closed'))

            await store.connect()
            expect(store.getState().error?.message).toBe('Closed')

            fake.mocks.status.mockResolvedValue(connectedStatus)
            await store.connect()
            expect(store.getState().error).toBeUndefined()
        })
    })

    describe('disconnect', () => {
        it('takes the status the SDK reports when the session ends', async () => {
            const fake = fakeSdk()
            fake.restoreSession()
            const { store } = await startedStore(fake)
            fake.mocks.disconnect.mockImplementation(async () => {
                fake.emit('StatusChanged', disconnectedStatus)
                return null
            })

            await store.disconnect()

            expect(store.getState()).toMatchObject({
                status: disconnectedStatus,
                accounts: [],
            })
        })

        it('ends the session even if the SDK reports nothing', async () => {
            const fake = fakeSdk()
            fake.restoreSession()
            const { store } = await startedStore(fake)

            await store.disconnect()

            expect(store.getState()).toMatchObject({
                status: undefined,
                accounts: [],
            })
        })

        it('keeps the error of a wallet that refuses', async () => {
            const { fake, store } = await startedStore()
            fake.mocks.disconnect.mockRejectedValue(new Error('Locked'))

            await store.disconnect()

            expect(store.getState().error?.message).toBe('Locked')
        })
    })

    it('keeps the error of open()', async () => {
        const { fake, store } = await startedStore()
        fake.mocks.open.mockRejectedValue(new Error('No popup'))

        await store.open()

        expect(store.getState().error?.message).toBe('No popup')
    })

    describe('events', () => {
        it('updates the status of the current session', async () => {
            const fake = fakeSdk()
            fake.restoreSession()
            const { store } = await startedStore(fake)
            const refreshed = {
                ...connectedStatus,
                session: { accessToken: 'token-2', userId: 'alice' },
            }

            fake.emit('StatusChanged', refreshed)

            expect(store.getState().status).toBe(refreshed)
            expect(fake.mocks.listAccounts).toHaveBeenCalledTimes(1)
        })

        it('clears the accounts when the wallet ends the session', async () => {
            const fake = fakeSdk()
            fake.restoreSession()
            const { store } = await startedStore(fake)

            fake.emit('StatusChanged', disconnectedStatus)

            expect(store.getState()).toMatchObject({
                status: disconnectedStatus,
                accounts: [],
            })
        })

        it('lists the accounts when the wallet reports a connection', async () => {
            const { fake, store } = await startedStore()

            fake.emit('Connected', connectedStatus)
            await flush()

            expect(store.getState()).toMatchObject({
                status: connectedStatus,
                accounts: [alice, bob],
            })
        })

        it('takes the accounts of accountsChanged, also a single wallet', async () => {
            const { fake, store } = await startedStore()

            fake.emit('AccountsChanged', bob)

            expect(store.getState().accounts).toEqual([bob])
        })
    })

    describe('refreshAccounts', () => {
        it('keeps the error', async () => {
            const { fake, store } = await startedStore()
            fake.mocks.listAccounts.mockRejectedValue(new Error('Expired'))

            await store.refreshAccounts()

            expect(store.getState().error?.message).toBe('Expired')
        })

        it('ignores accounts of a session that ended', async () => {
            const fake = fakeSdk()
            fake.restoreSession()
            const { store } = await startedStore(fake)
            const accounts = deferred<unknown>()
            fake.mocks.listAccounts.mockReturnValue(accounts.promise)

            const refresh = store.refreshAccounts()
            fake.emit('StatusChanged', disconnectedStatus)
            accounts.resolve([alice])
            await refresh

            expect(store.getState().accounts).toEqual([])
        })

        it('ignores the error of a session that ended', async () => {
            const fake = fakeSdk()
            fake.restoreSession()
            const { store } = await startedStore(fake)
            const accounts = deferred<unknown>()
            fake.mocks.listAccounts.mockReturnValue(accounts.promise)

            const refresh = store.refreshAccounts()
            fake.emit('StatusChanged', disconnectedStatus)
            accounts.reject(new Error('Expired'))
            await refresh

            expect(store.getState().error).toBeUndefined()
        })
    })
})
