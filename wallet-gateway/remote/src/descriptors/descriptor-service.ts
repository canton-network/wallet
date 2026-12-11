// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

import type { DescriberRegistry } from '@canton-network/core-clear-signing'
import type { Store } from '@canton-network/core-wallet-store'
import type { Logger } from 'pino'

/** A clear-signing descriptor, with the kind of payload it applies to and what it is bound to. */
export interface ServedDescriptor {
    kind: string
    bindingKey: string
    /** The descriptor JSON text, exactly as it was read or uploaded. */
    descriptor: string
    /** `config` for a descriptor read from the configured folder, `user` for one the user uploaded. */
    source: 'config' | 'user'
}

/** Where the gateway's clear-signing descriptors come from. */
export interface DescriptorService {
    /** The descriptors available, optionally only those of one payload kind. */
    list(kind?: string): Promise<ServedDescriptor[]>
}

/** The descriptor files that cannot be used. Starting the gateway with them is refused. */
export class DescriptorLoadError extends Error {
    constructor(
        readonly path: string,
        readonly problems: string[]
    ) {
        super(
            `cannot load the clear-signing descriptors in '${path}': ${problems.join('; ')}`
        )
        this.name = 'DescriptorLoadError'
    }
}

/** Descriptors held in memory. Read once, when the gateway starts. */
export class InMemoryDescriptorService implements DescriptorService {
    constructor(
        private readonly descriptors: readonly ServedDescriptor[] = []
    ) {}

    /**
     * Reads every `.json` file under `path`, in subfolders too. Each file must name the schema of a
     * kind `registry` describes, be valid, and carry signatures that verify, and no two may be
     * bound to the same kind and binding key.
     *
     * @throws DescriptorLoadError listing every file that cannot be used
     */
    static async fromFolder(
        path: string,
        registry: DescriberRegistry,
        logger?: Logger
    ): Promise<InMemoryDescriptorService> {
        const problems: string[] = []
        const byBinding = new Map<string, { file: string } & ServedDescriptor>()
        for (const file of await jsonFiles(path)) {
            const name = relative(path, file)
            const text = await readFile(file, 'utf8')
            const describer = registry.getDescriberForDescriptor(text)
            if (!describer) {
                problems.push(
                    `${name}: does not name the schema of a supported payload kind`
                )
                continue
            }
            const checked = await describer.checkDescriptor(text)
            if (!checked.ok) {
                problems.push(`${name}: ${checked.problems.join('; ')}`)
                continue
            }
            const { kind, bindingKey } = checked.binding
            const key = JSON.stringify([kind, bindingKey])
            const earlier = byBinding.get(key)
            if (earlier) {
                problems.push(
                    `${name}: bound to ${kind} '${bindingKey}' like ${earlier.file}`
                )
                continue
            }
            byBinding.set(key, {
                file: name,
                kind,
                bindingKey,
                descriptor: text,
                source: 'config',
            })
        }
        if (problems.length > 0) {
            throw new DescriptorLoadError(path, problems)
        }
        const descriptors = [...byBinding.values()].map(
            ({ kind, bindingKey, descriptor, source }) => ({
                kind,
                bindingKey,
                descriptor,
                source,
            })
        )
        logger?.info(
            { path, count: descriptors.length },
            'Loaded clear-signing descriptors'
        )
        return new InMemoryDescriptorService(descriptors)
    }

    async list(kind?: string): Promise<ServedDescriptor[]> {
        return this.descriptors
            .filter((d) => kind === undefined || d.kind === kind)
            .map((d) => ({ ...d }))
    }
}

/**
 * The descriptors a user uploaded, over those another service lists. An uploaded descriptor
 * replaces a listed one of the same kind and binding key, so `clearSign` never sees two for one
 * template.
 */
export class StoreDescriptorService implements DescriptorService {
    constructor(
        private readonly base: DescriptorService,
        private readonly store: Pick<Store, 'listClearSigningDescriptors'>
    ) {}

    async list(kind?: string): Promise<ServedDescriptor[]> {
        const uploaded = await this.store.listClearSigningDescriptors(kind)
        const replaced = new Set(uploaded.map(bindingOf))
        const listed = (await this.base.list(kind)).filter(
            (d) => !replaced.has(bindingOf(d))
        )
        return [
            ...listed,
            ...uploaded.map((d): ServedDescriptor => ({
                ...d,
                source: 'user',
            })),
        ]
    }
}

const bindingOf = ({
    kind,
    bindingKey,
}: {
    kind: string
    bindingKey: string
}) => JSON.stringify([kind, bindingKey])

/** The `.json` files under `path`, sorted, so the order of the list does not depend on the disk. */
async function jsonFiles(path: string): Promise<string[]> {
    const entries = await readdir(path, { withFileTypes: true })
    const files: string[] = []
    for (const entry of entries) {
        const full = join(path, entry.name)
        if (entry.isDirectory()) {
            files.push(...(await jsonFiles(full)))
        } else if (entry.isFile() && entry.name.endsWith('.json')) {
            files.push(full)
        }
    }
    return files.sort()
}
