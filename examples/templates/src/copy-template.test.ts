// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    mkdir,
    mkdtemp,
    readFile,
    readdir,
    rm,
    writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { findPackageJSONMock } = vi.hoisted(() => ({
    findPackageJSONMock: vi.fn(),
}))

vi.mock('node:module', () => ({
    findPackageJSON: findPackageJSONMock,
}))

import { copyTemplate } from './copy-template.ts'

let root: string
let packageDirectory: string
let templateDirectory: string
let destination: string

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'copy-template-'))
    packageDirectory = join(root, 'package')
    templateDirectory = join(packageDirectory, 'dist/templates/fixture')
    destination = join(root, 'output')
    await mkdir(join(templateDirectory, 'nested'), { recursive: true })
    await writeFile(join(packageDirectory, 'package.json'), '{}')
    await writeFile(join(templateDirectory, '_gitignore'), 'node_modules\n')
    await writeFile(join(templateDirectory, 'README.md'), 'starter')
    await writeFile(join(templateDirectory, 'nested', 'file.txt'), 'nested')
    findPackageJSONMock.mockReturnValue(join(packageDirectory, 'package.json'))
})

afterEach(async () => {
    await rm(root, { recursive: true, force: true })
    vi.clearAllMocks()
})

it('copies a built template and renames _gitignore', async () => {
    await copyTemplate('fixture', destination)

    expect(await readFile(join(destination, '.gitignore'), 'utf8')).toBe(
        'node_modules\n'
    )
    expect(await readFile(join(destination, 'README.md'), 'utf8')).toBe(
        'starter'
    )
    expect(await readFile(join(destination, 'nested/file.txt'), 'utf8')).toBe(
        'nested'
    )
    expect((await readdir(destination)).sort()).toEqual([
        '.gitignore',
        'README.md',
        'nested',
    ])
})

it('refuses to copy into a non-empty destination without changing it', async () => {
    await mkdir(destination)
    await writeFile(join(destination, 'existing.txt'), 'preserve')

    await expect(copyTemplate('fixture', destination)).rejects.toThrow(
        `Destination is not empty: ${destination}`
    )

    expect(await readdir(destination)).toEqual(['existing.txt'])
    expect(await readFile(join(destination, 'existing.txt'), 'utf8')).toBe(
        'preserve'
    )
})

it('reports when the package manifest cannot be located', async () => {
    findPackageJSONMock.mockReturnValueOnce(undefined)

    await expect(copyTemplate('fixture', destination)).rejects.toThrow(
        'Cannot locate the starter templates package.'
    )
})

it('rejects a missing template directory', async () => {
    await expect(copyTemplate('missing', destination)).rejects.toThrow()
})
