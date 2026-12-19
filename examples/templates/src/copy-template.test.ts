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
import { pathToFileURL } from 'node:url'

import { afterEach, beforeEach, expect, it } from 'vitest'

import { copyTemplate } from './copy-template.ts'

let root: string
let packageDirectory: string
let templateDirectory: string
let destination: string
// A module of the package, like the built dist/index.js
let from: URL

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
    from = pathToFileURL(join(packageDirectory, 'dist/index.js'))
})

afterEach(async () => {
    await rm(root, { recursive: true, force: true })
})

it('copies a built template and renames _gitignore', async () => {
    await copyTemplate('fixture', destination, from)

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

    await expect(copyTemplate('fixture', destination, from)).rejects.toThrow(
        `Destination is not empty: ${destination}`
    )

    expect(await readdir(destination)).toEqual(['existing.txt'])
    expect(await readFile(join(destination, 'existing.txt'), 'utf8')).toBe(
        'preserve'
    )
})

it('finds the package root from a nested module', async () => {
    const nested = pathToFileURL(join(packageDirectory, 'dist/cli/deep/x.js'))

    await copyTemplate('fixture', destination, nested)

    expect(await readFile(join(destination, 'README.md'), 'utf8')).toBe(
        'starter'
    )
})

it('reports when the package manifest cannot be located', async () => {
    await rm(join(packageDirectory, 'package.json'))

    await expect(copyTemplate('fixture', destination, from)).rejects.toThrow(
        'Cannot locate the starter templates package.'
    )
})

it('rejects a missing template directory', async () => {
    await expect(copyTemplate('missing', destination, from)).rejects.toThrow()
})
