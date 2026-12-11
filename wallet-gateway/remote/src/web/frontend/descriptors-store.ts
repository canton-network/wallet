// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ClearSigningDescriptor } from '@canton-network/core-wallet-user-rpc-client'

import { detectCurrentOrigin } from './listeners.ts'
import { createUserClient } from './rpc-client.ts'
import { stateManager } from './state-manager.ts'

export type StoredDescriptor = ClearSigningDescriptor

async function userClient() {
    const origin = await detectCurrentOrigin()
    const token = await stateManager.accessToken.get(origin)
    return createUserClient(token)
}

/** The descriptors stored for the logged-in user, of every kind. A new user has none. */
export async function listDescriptors(): Promise<StoredDescriptor[]> {
    const client = await userClient()
    const result = await client.request({
        method: 'listClearSigningDescriptors',
        params: {},
    })
    return result.descriptors
}

/**
 * Stores a descriptor for the logged-in user. An earlier one of the same kind and binding key is
 * replaced. `text` is sent unchanged.
 */
export async function addDescriptor(text: string): Promise<StoredDescriptor> {
    const client = await userClient()
    return client.request({
        method: 'setClearSigningDescriptor',
        params: { descriptor: text },
    })
}

/** Removes the stored descriptor of this kind and binding key. */
export async function removeDescriptor(
    key: Pick<StoredDescriptor, 'kind' | 'bindingKey'>
): Promise<void> {
    const client = await userClient()
    await client.request({
        method: 'removeClearSigningDescriptor',
        params: { kind: key.kind, bindingKey: key.bindingKey },
    })
}
