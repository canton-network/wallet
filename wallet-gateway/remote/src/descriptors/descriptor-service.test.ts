// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
    defaultDescriberRegistry,
    SCHEMA_ID,
} from '@canton-network/core-clear-signing'
import { createTestSigner } from '@canton-network/core-clear-signing/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
    DescriptorLoadError,
    InMemoryDescriptorService,
    StoreDescriptorService,
    type ServedDescriptor,
} from './descriptor-service.ts'

const signer = await createTestSigner()
const PKG = 'aa'.repeat(32)

const descriptor = (entityName: string) => ({
    $schema: SCHEMA_ID,
    context: {
        preparedTransaction: {
            template: { packageId: PKG, moduleName: 'Mod', entityName },
        },
    },
    metadata: { version: '1.0.0', publisher: 'test', name: entityName },
    display: { formats: { create: { intent: `Create ${entityName}` } } },
})

const signed = async (entityName: string) =>
    JSON.stringify(await signer.sign(descriptor(entityName)))

describe('InMemoryDescriptorService', () => {
    let dir: string

    beforeEach(async () => {
        dir = await mkdtemp(join(tmpdir(), 'descriptors-'))
    })

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true })
    })

    const write = async (name: string, text: string) => {
        await mkdir(join(dir, name, '..'), { recursive: true })
        await writeFile(join(dir, name), text)
    }

    it('lists nothing when it has no descriptors', async () => {
        await expect(new InMemoryDescriptorService().list()).resolves.toEqual(
            []
        )
    })

    it('reads every json file under the folder, subfolders included', async () => {
        const a = await signed('A')
        const b = await signed('B')
        await write('a.json', a)
        await write('nested/deeper/b.json', b)
        await write('notes.txt', 'not a descriptor')

        const service = await InMemoryDescriptorService.fromFolder(
            dir,
            defaultDescriberRegistry
        )

        await expect(service.list()).resolves.toEqual([
            {
                kind: 'canton-prepared-transaction',
                bindingKey: `${PKG}:Mod:A`,
                descriptor: a,
                source: 'config',
            },
            {
                kind: 'canton-prepared-transaction',
                bindingKey: `${PKG}:Mod:B`,
                descriptor: b,
                source: 'config',
            },
        ])
    })

    it('lists the descriptors of one kind', async () => {
        await write('a.json', await signed('A'))
        const service = await InMemoryDescriptorService.fromFolder(
            dir,
            defaultDescriberRegistry
        )

        await expect(
            service.list('canton-prepared-transaction')
        ).resolves.toHaveLength(1)
        await expect(service.list('eip712')).resolves.toEqual([])
    })

    it('hands out copies, so a caller cannot change what the service holds', async () => {
        await write('a.json', await signed('A'))
        const service = await InMemoryDescriptorService.fromFolder(
            dir,
            defaultDescriberRegistry
        )

        const first = await service.list()
        first[0]!.bindingKey = 'changed'

        expect((await service.list())[0]!.bindingKey).toBe(`${PKG}:Mod:A`)
    })

    it('refuses to start with a file that cannot be used, and names every one', async () => {
        await write('ok.json', await signed('Ok'))
        await write('unsigned.json', JSON.stringify(descriptor('Unsigned')))
        await write('other-schema.json', '{"$schema":"https://example.org/x"}')
        await write('broken.json', '{ not json')

        const load = InMemoryDescriptorService.fromFolder(
            dir,
            defaultDescriberRegistry
        )

        await expect(load).rejects.toBeInstanceOf(DescriptorLoadError)
        const error = (await load.catch(
            (e: unknown) => e
        )) as DescriptorLoadError
        expect(error.problems).toEqual([
            expect.stringMatching(/^broken\.json: /),
            expect.stringMatching(
                /^other-schema\.json: .*supported payload kind/
            ),
            expect.stringMatching(/^unsigned\.json: .*no signatures/),
        ])
    })

    it('refuses two files bound to the same kind and binding key', async () => {
        await write('a.json', await signed('A'))
        await write('b.json', await signed('A'))

        const load = InMemoryDescriptorService.fromFolder(
            dir,
            defaultDescriberRegistry
        )

        await expect(load).rejects.toThrow(
            new RegExp(
                `b\\.json: bound to canton-prepared-transaction '${PKG}:Mod:A' like a\\.json`
            )
        )
    })

    it('fails when the folder does not exist', async () => {
        await expect(
            InMemoryDescriptorService.fromFolder(
                join(dir, 'missing'),
                defaultDescriberRegistry
            )
        ).rejects.toThrow(/ENOENT/)
    })

    it('loads the example descriptors', async () => {
        const service = await InMemoryDescriptorService.fromFolder(
            join(
                import.meta.dirname,
                '../../../../core/clear-signing/examples/descriptors'
            ),
            defaultDescriberRegistry
        )

        expect((await service.list()).length).toBeGreaterThan(30)
    })
})

describe('StoreDescriptorService', () => {
    const configured = (
        kind: string,
        bindingKey: string
    ): ServedDescriptor => ({
        kind,
        bindingKey,
        descriptor: `configured ${bindingKey}`,
        source: 'config',
    })
    const uploaded = (kind: string, bindingKey: string) => ({
        kind,
        bindingKey,
        descriptor: `uploaded ${bindingKey}`,
    })
    const storeOf = (
        ...records: ReturnType<typeof uploaded>[]
    ): {
        listClearSigningDescriptors: (
            kind?: string
        ) => Promise<ReturnType<typeof uploaded>[]>
    } => ({
        listClearSigningDescriptors: async (kind) =>
            records.filter((r) => kind === undefined || r.kind === kind),
    })

    it('lists the configured descriptors, then the uploaded ones', async () => {
        const service = new StoreDescriptorService(
            new InMemoryDescriptorService([configured('k', 'a')]),
            storeOf(uploaded('k', 'b'))
        )

        await expect(service.list()).resolves.toEqual([
            configured('k', 'a'),
            { ...uploaded('k', 'b'), source: 'user' },
        ])
    })

    it('lets an uploaded descriptor replace the configured one of the same kind and binding key', async () => {
        const service = new StoreDescriptorService(
            new InMemoryDescriptorService([
                configured('k', 'a'),
                configured('k', 'b'),
            ]),
            storeOf(uploaded('k', 'a'))
        )

        await expect(service.list()).resolves.toEqual([
            configured('k', 'b'),
            { ...uploaded('k', 'a'), source: 'user' },
        ])
    })

    it('keeps a configured descriptor of the same binding key under another kind', async () => {
        const service = new StoreDescriptorService(
            new InMemoryDescriptorService([configured('k1', 'a')]),
            storeOf(uploaded('k2', 'a'))
        )

        await expect(service.list()).resolves.toHaveLength(2)
    })

    it('lists the descriptors of one kind', async () => {
        const service = new StoreDescriptorService(
            new InMemoryDescriptorService([
                configured('k1', 'a'),
                configured('k2', 'b'),
            ]),
            storeOf(uploaded('k1', 'c'), uploaded('k2', 'd'))
        )

        await expect(service.list('k2')).resolves.toEqual([
            configured('k2', 'b'),
            { ...uploaded('k2', 'd'), source: 'user' },
        ])
    })
})
