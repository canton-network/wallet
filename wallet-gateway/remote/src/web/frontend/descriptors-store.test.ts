// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { request, createUserClient } = vi.hoisted(() => ({
    request: vi.fn(),
    createUserClient: vi.fn(),
}))

vi.mock('./listeners.ts', () => ({
    detectCurrentOrigin: () => Promise.resolve('http://localhost'),
}))
vi.mock('./state-manager.ts', () => ({
    stateManager: {
        accessToken: { get: () => Promise.resolve('session-token') },
    },
}))
vi.mock('./rpc-client.ts', () => ({
    createUserClient: (token?: string) => {
        createUserClient(token)
        return Promise.resolve({ request })
    },
}))

import { listDescriptors } from './descriptors-store.ts'

describe('descriptors store', () => {
    beforeEach(() => {
        request.mockReset()
        createUserClient.mockReset()
    })

    it('lists the descriptors with the token of the session', async () => {
        const descriptors = [
            {
                kind: 'canton-prepared-transaction',
                bindingKey: 'pkg:Mod:Ent',
                descriptor: '{}',
            },
        ]
        request.mockResolvedValue({ descriptors })

        await expect(listDescriptors()).resolves.toEqual(descriptors)

        expect(createUserClient).toHaveBeenCalledWith('session-token')
        expect(request).toHaveBeenCalledWith({
            method: 'listClearSigningDescriptors',
            params: {},
        })
    })

    it('has none when there are none', async () => {
        request.mockResolvedValue({ descriptors: [] })

        await expect(listDescriptors()).resolves.toEqual([])
    })
})
