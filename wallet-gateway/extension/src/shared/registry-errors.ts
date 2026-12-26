// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { errorCodes, rpcErrors } from '@canton-network/core-rpc-errors'

/**
 * The `data` of the error `token.registries.add` rejects with when the
 * registry doesn't answer. The page can then ask for the host permission
 * and retry.
 */
export const REGISTRY_UNREACHABLE = { reason: 'registry-unreachable' } as const

export function registryUnreachableError(message: string) {
    return rpcErrors.resourceUnavailable({
        message,
        data: REGISTRY_UNREACHABLE,
    })
}

export function isRegistryUnreachable(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false
    const { code, data } = error as { code?: unknown; data?: unknown }
    return (
        code === errorCodes.rpc.resourceUnavailable &&
        typeof data === 'object' &&
        data !== null &&
        (data as { reason?: unknown }).reason === REGISTRY_UNREACHABLE.reason
    )
}
