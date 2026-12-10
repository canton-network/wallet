// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    errorCodes,
    JsonRpcError,
    type StatusEvent,
    type Wallet,
} from '@canton-network/dapp-sdk'
import { vi, type Mock } from 'vitest'

import type { DappSdk } from '../types.ts'

export const alice: Wallet = {
    primary: true,
    partyId: 'alice::1220',
    status: 'allocated',
    hint: 'alice',
    publicKey: 'alice-key',
    namespace: '1220',
    networkId: 'canton:local',
    signingProviderId: 'participant',
}

export const bob: Wallet = {
    ...alice,
    primary: false,
    partyId: 'bob::1220',
    hint: 'bob',
    publicKey: 'bob-key',
}

export const connectedStatus: StatusEvent = {
    provider: { id: 'gateway', providerType: 'remote' },
    connection: { isConnected: true, isNetworkConnected: true },
    session: { accessToken: 'token-1', userId: 'alice' },
}

export const disconnectedStatus: StatusEvent = {
    provider: { id: 'gateway', providerType: 'remote' },
    connection: {
        isConnected: false,
        isNetworkConnected: false,
        reason: 'Disconnected',
    },
}

export const notConnected = (): JsonRpcError =>
    new JsonRpcError(errorCodes.provider.unauthorized, 'Not connected')

type Listener = (event: unknown) => void

const EVENTS = [
    'StatusChanged',
    'AccountsChanged',
    'Connected',
    'TxChanged',
    'MessageSignature',
] as const

export type FakeEvent = (typeof EVENTS)[number]

type Subscriptions = Record<
    `on${FakeEvent}` | `removeOn${FakeEvent}`,
    Mock<(listener: Listener) => Promise<void>>
>

/** Settles once the promise chains started so far have run. */
export const flush = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 0))

/** A promise that the test settles. */
export function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

/**
 * An SDK with no session. Its methods are mocks, and `emit` sends an
 * event to the listeners, as the SDK does.
 */
export function fakeSdk() {
    const listeners = new Map<FakeEvent, Set<Listener>>(
        EVENTS.map((event) => [event, new Set()])
    )
    const subscriptions = Object.fromEntries(
        EVENTS.flatMap((event) => [
            [
                `on${event}`,
                vi.fn(async (listener: Listener) => {
                    listeners.get(event)!.add(listener)
                }),
            ],
            [
                `removeOn${event}`,
                vi.fn(async (listener: Listener) => {
                    listeners.get(event)!.delete(listener)
                }),
            ],
        ])
    ) as Subscriptions

    const mocks = {
        init: vi.fn(async (_options?: unknown) => {}),
        connect: vi.fn(async () => connectedStatus.connection),
        disconnect: vi.fn(async (): Promise<null> => null),
        isConnected: vi.fn(async () => disconnectedStatus.connection),
        status: vi.fn(async (): Promise<StatusEvent> => {
            throw notConnected()
        }),
        listAccounts: vi.fn(async (): Promise<unknown> => [alice, bob]),
        prepareExecute: vi.fn(async (_params: unknown): Promise<null> => null),
        prepareExecuteAndWait: vi.fn(async (_params: unknown) => ({})),
        signMessage: vi.fn(async (_params: unknown) => ({})),
        ledgerApi: vi.fn(async (_params: unknown): Promise<unknown> => ({})),
        open: vi.fn(async () => {}),
        getConnectedProvider: vi.fn(() => null),
        ...subscriptions,
    }

    return {
        sdk: mocks as unknown as DappSdk,
        mocks,
        emit(event: FakeEvent, payload: unknown) {
            for (const listener of listeners.get(event)!) listener(payload)
        },
        listenerCount: (event: FakeEvent) => listeners.get(event)!.size,
        /** The SDK restores a connected session on `init()`. */
        restoreSession() {
            mocks.status.mockResolvedValue(connectedStatus)
        },
    }
}
