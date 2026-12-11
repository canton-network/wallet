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

/** The descriptors the gateway makes available, of every kind. */
export async function listDescriptors(): Promise<StoredDescriptor[]> {
    const client = await userClient()
    const result = await client.request({
        method: 'listClearSigningDescriptors',
        params: {},
    })
    return result.descriptors
}
