// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { deferred, fakeSdk } from './__tests__/fake-sdk.ts'
import { renderHook, settle } from './__tests__/render-hook.tsx'
import {
    useLedgerApi,
    usePrepareExecute,
    usePrepareExecuteAndWait,
    useSignMessage,
} from './actions.ts'

const commands = { commands: [] }

describe('action hooks', () => {
    it('usePrepareExecute calls prepareExecute', async () => {
        const fake = fakeSdk()
        const { result } = await renderHook(usePrepareExecute, {
            sdk: fake.sdk,
        })

        await settle(() => result.current.mutateAsync(commands))

        expect(fake.mocks.prepareExecute).toHaveBeenCalledWith(commands)
        expect(result.current.data).toBeNull()
    })

    it('useSignMessage calls signMessage', async () => {
        const fake = fakeSdk()
        fake.mocks.signMessage.mockResolvedValue({ signature: 'sig' })
        const { result } = await renderHook(useSignMessage, { sdk: fake.sdk })

        await settle(() => result.current.mutateAsync({ message: 'hello' }))

        expect(fake.mocks.signMessage).toHaveBeenCalledWith({
            message: 'hello',
        })
        expect(result.current.data).toEqual({ signature: 'sig' })
    })

    it('useLedgerApi calls ledgerApi', async () => {
        const fake = fakeSdk()
        fake.mocks.ledgerApi.mockResolvedValue({ offset: 42 })
        const { result } = await renderHook(useLedgerApi, { sdk: fake.sdk })
        const params = {
            resource: '/v2/state/ledger-end',
            requestMethod: 'get',
        } as const

        let offset: unknown
        await settle(async () => {
            offset = (await result.current.mutateAsync(params)).offset
        })

        expect(fake.mocks.ledgerApi).toHaveBeenCalledWith(params)
        expect(offset).toBe(42)
        expect(result.current.data).toEqual({ offset: 42 })
    })

    describe('usePrepareExecuteAndWait', () => {
        it('is pending until the transaction executes', async () => {
            const fake = fakeSdk()
            const executed = deferred<object>()
            fake.mocks.prepareExecuteAndWait.mockReturnValue(executed.promise)
            const { result } = await renderHook(usePrepareExecuteAndWait, {
                sdk: fake.sdk,
            })

            await settle(() => result.current.mutate(commands))
            expect(result.current.isPending).toBe(true)

            await settle(() => executed.resolve({ tx: { status: 'executed' } }))
            expect(result.current).toMatchObject({
                isPending: false,
                data: { tx: { status: 'executed' } },
                error: undefined,
            })
        })

        it('keeps the error, and mutateAsync rejects with it', async () => {
            const fake = fakeSdk()
            const rejected = new Error('User rejected')
            fake.mocks.prepareExecuteAndWait.mockRejectedValue(rejected)
            const { result } = await renderHook(usePrepareExecuteAndWait, {
                sdk: fake.sdk,
            })

            let thrown: unknown
            await settle(() =>
                result.current.mutateAsync(commands).catch((error) => {
                    thrown = error
                })
            )

            expect(thrown).toBe(rejected)
            expect(result.current).toMatchObject({
                isPending: false,
                data: undefined,
                error: rejected,
            })
        })

        it('mutate keeps the error without rejecting', async () => {
            const fake = fakeSdk()
            fake.mocks.prepareExecuteAndWait.mockRejectedValue(
                new Error('Failed')
            )
            const { result } = await renderHook(usePrepareExecuteAndWait, {
                sdk: fake.sdk,
            })

            await settle(() => result.current.mutate(commands))

            expect(result.current.error?.message).toBe('Failed')
        })

        it('shows only the last run', async () => {
            const fake = fakeSdk()
            const first = deferred<object>()
            const second = deferred<object>()
            fake.mocks.prepareExecuteAndWait
                .mockReturnValueOnce(first.promise)
                .mockReturnValueOnce(second.promise)
            const { result } = await renderHook(usePrepareExecuteAndWait, {
                sdk: fake.sdk,
            })

            await settle(() => {
                result.current.mutate(commands)
                result.current.mutate(commands)
            })
            await settle(() => second.resolve({ tx: 'second' }))
            await settle(() => first.reject(new Error('first')))

            expect(result.current).toMatchObject({
                data: { tx: 'second' },
                error: undefined,
            })
        })

        it('reset() clears the state and ignores the run in progress', async () => {
            const fake = fakeSdk()
            const executed = deferred<object>()
            fake.mocks.prepareExecuteAndWait.mockReturnValue(executed.promise)
            const { result } = await renderHook(usePrepareExecuteAndWait, {
                sdk: fake.sdk,
            })

            await settle(() => result.current.mutate(commands))
            await settle(() => result.current.reset())
            await settle(() => executed.resolve({ tx: 'late' }))

            expect(result.current).toMatchObject({
                isPending: false,
                data: undefined,
                error: undefined,
            })
        })
    })
})
