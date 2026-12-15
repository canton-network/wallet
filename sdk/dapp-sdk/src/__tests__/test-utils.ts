// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Provider } from '@canton-network/core-splice-provider'
import type { RpcTypes as DappRpcTypes } from '@canton-network/core-wallet-dapp-rpc-client'
import { vi, type Mock } from 'vitest'

/**
 * A dapp provider mock that is also assignable to Provider<DappRpcTypes>,
 * so tests can pass it to source code directly and still call vitest mock
 * methods (mockResolvedValue, toHaveBeenCalledWith, ...) on its members
 * without casting.
 */

export type MockProvider = Provider<DappRpcTypes> & {
    request: Mock<Provider<DappRpcTypes>['request']>
    on: Mock<Provider<DappRpcTypes>['on']>
    emit: Mock<Provider<DappRpcTypes>['emit']>
    removeListener: Mock<Provider<DappRpcTypes>['removeListener']>
}

/** Its `emit` calls the listeners registered with `on`, like a real provider. */
export const makeMockProvider = (): MockProvider => {
    const listeners = new Map<string, ((...args: unknown[]) => void)[]>()
    const provider = {
        request: vi.fn(),
        on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
            listeners.set(event, [...(listeners.get(event) ?? []), listener])
            return provider
        }),
        emit: vi.fn((event: string, ...args: unknown[]) => {
            const current = listeners.get(event) ?? []
            current.forEach((listener) => listener(...args))
            return current.length > 0
        }),
        removeListener: vi.fn(
            (event: string, listener: (...args: unknown[]) => void) => {
                listeners.set(
                    event,
                    (listeners.get(event) ?? []).filter((l) => l !== listener)
                )
                return provider
            }
        ),
    }
    return provider as unknown as MockProvider
}
