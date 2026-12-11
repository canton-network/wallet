// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { parseDescriptorText } from '@canton-network/core-clear-signing'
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

import {
    addDescriptor,
    listDescriptors,
    removeDescriptor,
    type StoredDescriptor,
} from './descriptors-store.ts'

const PKG_1 = '11'.repeat(32)
const PKG_2 = '22'.repeat(32)

function template(
    packageId: string,
    entityName: string,
    name = entityName
): string {
    return JSON.stringify({
        $schema:
            'https://raw.githubusercontent.com/canton-network/wallet/main/api-specs/clear-signing/0.1.0/canton-clear-signing.schema.json',
        context: {
            preparedTransaction: {
                template: {
                    packageId,
                    moduleName: 'Canton.Internal.Ping',
                    entityName,
                },
            },
        },
        metadata: { version: '1.0.0', publisher: 'test', name },
        display: { formats: { create: { intent: 'Create it' } } },
    })
}

function nameOf(stored: { descriptor: string }): string {
    return parseDescriptorText(stored.descriptor).metadata.name
}

const KIND = 'canton-prepared-transaction'

describe('descriptors store', () => {
    let stored: StoredDescriptor[]

    beforeEach(() => {
        stored = []
        request.mockImplementation(
            async ({
                method,
                params,
            }: {
                method: string
                params?: {
                    descriptor?: string
                    kind?: string
                    bindingKey?: string
                }
            }) => {
                if (method === 'listClearSigningDescriptors') {
                    return { descriptors: stored }
                }
                if (method === 'setClearSigningDescriptor') {
                    const descriptor = params?.descriptor
                    if (!descriptor) throw new Error('missing descriptor')
                    const { packageId, moduleName, entityName } =
                        parseDescriptorText(descriptor).context
                            .preparedTransaction.template
                    const record = {
                        kind: KIND,
                        bindingKey: `${packageId}:${moduleName}:${entityName}`,
                        descriptor,
                        source: 'user' as const,
                    }
                    stored = [
                        ...stored.filter(
                            (item) => item.bindingKey !== record.bindingKey
                        ),
                        record,
                    ]
                    return record
                }
                if (method === 'removeClearSigningDescriptor') {
                    stored = stored.filter(
                        (item) =>
                            item.kind !== params?.kind ||
                            item.bindingKey !== params?.bindingKey
                    )
                    return null
                }
                throw new Error(`unexpected method ${method}`)
            }
        )
    })

    it('starts empty', async () => {
        expect(await listDescriptors()).toEqual([])
        expect(createUserClient).toHaveBeenCalledWith('session-token')
    })

    it('keeps two package ids and replaces the same one', async () => {
        await addDescriptor(template(PKG_1, 'Ping', 'first'))
        await addDescriptor(template(PKG_2, 'Ping', 'second'))
        await addDescriptor(template(PKG_1, 'Ping', 'replaced'))

        expect((await listDescriptors()).map(nameOf).sort()).toEqual([
            'replaced',
            'second',
        ])
    })

    it('returns the kind and binding key a descriptor was stored under', async () => {
        const text = template(PKG_1, 'Ping')
        await expect(addDescriptor(text)).resolves.toEqual({
            kind: KIND,
            bindingKey: `${PKG_1}:Canton.Internal.Ping:Ping`,
            descriptor: text,
            source: 'user',
        })
    })

    it('removes one descriptor by its kind and binding key', async () => {
        const ping = await addDescriptor(template(PKG_1, 'Ping'))
        await addDescriptor(template(PKG_2, 'Ping', 'other'))
        await removeDescriptor(ping)

        expect(request).toHaveBeenLastCalledWith({
            method: 'removeClearSigningDescriptor',
            params: { kind: KIND, bindingKey: ping.bindingKey },
        })
        expect((await listDescriptors()).map(nameOf)).toEqual(['other'])
    })

    it('removes a stored descriptor that the parser now rejects', async () => {
        // Stored under the v1 schema, before 0.1.0: it no longer parses. It is removed by the kind and
        // binding key it was stored under, so it never has to be read.
        const stale = {
            kind: KIND,
            bindingKey: `${PKG_1}:Canton.Internal.Ping:Ping`,
            source: 'user' as const,
            descriptor: JSON.stringify({
                $schema:
                    'https://example.org/canton-clear-signing/v1/schema.json',
                context: { template: { packageId: PKG_1 } },
            }),
        }
        expect(() => parseDescriptorText(stale.descriptor)).toThrow()
        stored = [stale]

        await removeDescriptor(stale)

        expect(await listDescriptors()).toEqual([])
    })
})
