// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const filesToHide = ['gitignore'] as const

/**
 * Finds the nearest directory with a package.json above `from`.
 *
 * This file only uses plain `fs` calls because Yarn PnP runs the package from
 * a zip archive by patching them. `findPackageJSON` from `node:module` and
 * `fs.cp`, which Node implements natively, don't see inside the archive.
 */
/** Copies a directory tree, failing rather than overwriting a file */
async function copyDirectory(source: string, target: string) {
    await mkdir(target, { recursive: true })
    for (const entry of await readdir(source, { withFileTypes: true })) {
        const from = join(source, entry.name)
        const to = join(target, entry.name)
        if (entry.isDirectory()) await copyDirectory(from, to)
        else await writeFile(to, await readFile(from), { flag: 'wx' })
    }
}

function findPackageRoot(from: string | URL) {
    let directory = dirname(fileURLToPath(from))
    while (!existsSync(join(directory, 'package.json'))) {
        const parent = dirname(directory)
        if (parent === directory) {
            throw new Error('Cannot locate the starter templates package.')
        }
        directory = parent
    }
    return directory
}

/**
 * Copies a built starter into a new or empty directory.
 *
 * @param templatePath The starter's path under `dist/templates`.
 * @param directory Where to create the app.
 * @param from A file inside this package, from which its root is found.
 */
export async function copyTemplate(
    templatePath: string,
    directory: string,
    from: string | URL = import.meta.url
) {
    // Written by prepareTemplates during the build, the same files that Vite+
    // copies from `createConfig.templates`.
    const template = join(findPackageRoot(from), 'dist/templates', templatePath)
    await mkdir(directory, { recursive: true })
    if ((await readdir(directory)).length > 0) {
        throw new Error(`Destination is not empty: ${directory}`)
    }

    for (const entry of await readdir(template, { withFileTypes: true })) {
        const hiddenName = filesToHide.find(
            (filename) => entry.name === `_${filename}`
        )
        const source = join(template, entry.name)
        const target = join(
            directory,
            hiddenName ? `.${hiddenName}` : entry.name
        )
        if (entry.isDirectory()) await copyDirectory(source, target)
        else await writeFile(target, await readFile(source), { flag: 'wx' })
    }
}
