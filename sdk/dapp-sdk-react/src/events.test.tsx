// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import {
    alice,
    connectedStatus,
    disconnectedStatus,
    fakeSdk,
    type FakeEvent,
} from './__tests__/fake-sdk.ts'
import { renderHook, settle } from './__tests__/render-hook.tsx'
import {
    useAccountsChanged,
    useConnected,
    useMessageSignature,
    useStatusChanged,
    useTxChanged,
} from './events.ts'

/** An event hook, the SDK event it follows, and an event to send. */
function eventCase<T>(
    name: string,
    useEvent: (listener: (event: T) => void) => void,
    event: FakeEvent,
    payload: unknown
) {
    return {
        name,
        useEvent: useEvent as (listener: (event: unknown) => void) => void,
        event,
        payload,
    }
}

const cases = [
    eventCase(
        'useStatusChanged',
        useStatusChanged,
        'StatusChanged',
        disconnectedStatus
    ),
    eventCase('useAccountsChanged', useAccountsChanged, 'AccountsChanged', [
        alice,
    ]),
    eventCase('useConnected', useConnected, 'Connected', connectedStatus),
    eventCase('useTxChanged', useTxChanged, 'TxChanged', {
        status: 'pending',
    }),
    eventCase('useMessageSignature', useMessageSignature, 'MessageSignature', {
        status: 'pending',
    }),
]

describe.each(cases)('$name', ({ useEvent, event, payload }) => {
    it('calls the listener until unmount', async () => {
        const fake = fakeSdk()
        const listener = vi.fn()
        const before = fake.listenerCount(event)

        const { unmount } = await renderHook(() => useEvent(listener), {
            sdk: fake.sdk,
        })
        await settle(() => fake.emit(event, payload))
        expect(listener).toHaveBeenCalledWith(payload)

        await unmount()
        expect(fake.listenerCount(event)).toBe(before)
    })
})

describe('event hooks', () => {
    it('call the latest listener without subscribing again', async () => {
        const fake = fakeSdk()
        const first = vi.fn()
        const second = vi.fn()
        const { result } = await renderHook(
            () => {
                const [listener, setListener] = useState(() => first)
                useTxChanged(listener)
                return setListener
            },
            { sdk: fake.sdk }
        )
        const subscriptions = fake.mocks.onTxChanged.mock.calls.length

        await settle(() => result.current(() => second))
        await settle(() => fake.emit('TxChanged', { status: 'pending' }))

        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
        expect(fake.mocks.onTxChanged.mock.calls.length).toBe(subscriptions)
    })
})
