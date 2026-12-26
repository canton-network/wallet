// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'

import { applyEdits, modify } from 'jsonc-parser'

const ignored = new Set(['node_modules', 'dist', '.DS_Store'])

// The `nx` key in a starter's tsconfig keeps `nx sync` from adding project
// references to the workspace SDKs. It means nothing in a generated app.
const tsconfig = /^tsconfig(?:\..+)?\.json$/
const removeNxConfig = (contents: string) =>
    applyEdits(contents, modify(contents, ['nx'], undefined, {}))

// Matches the header enforced by `header/header` in .oxlintrc.json for any
// year or year range, plus the blank line that follows it.
const copyrightHeader =
    /^\/\/ Copyright \(c\) \d{4}(?:-\d{4})? Digital Asset \(Switzerland\) GmbH and\/or its affiliates\. All rights reserved\.\r?\n\/\/ SPDX-License-Identifier: Apache-2\.0(?:\r?\n|$)(?:\r?\n)?/gm

// Fails the build if the header wording changes and stops matching above.
const leftoverHeader = /SPDX-License-Identifier|Copyright \(c\)/

/**
 * Writes the publishable copy of the starter templates: without installed
 * dependencies, build output, copyright headers, or the `nx` key in tsconfig
 * files. Both the CLI and Vite+
 * (through `createConfig.templates`) copy starters from this output as-is.
 */
export async function prepareTemplates(source: string, output: string) {
    await rm(output, { recursive: true, force: true })
    await cp(source, output, {
        recursive: true,
        filter: (path) => !ignored.has(basename(path)),
    })

    const entries = await readdir(output, {
        recursive: true,
        withFileTypes: true,
    })
    const leftovers: string[] = []
    for (const entry of entries) {
        if (!entry.isFile()) continue

        const file = join(entry.parentPath, entry.name)
        const contents = await readFile(file, 'utf8')
        let stripped = contents.replace(copyrightHeader, '')
        if (tsconfig.test(entry.name)) stripped = removeNxConfig(stripped)
        if (stripped !== contents) await writeFile(file, stripped)

        stripped.split('\n').forEach((line, index) => {
            if (leftoverHeader.test(line)) {
                leftovers.push(`${relative(output, file)}:${index + 1}`)
            }
        })
    }

    if (leftovers.length > 0) {
        throw new Error(
            `Copyright headers remain in the starter templates. Update copyrightHeader in prepare-templates.ts to match them:\n${leftovers.join('\n')}`
        )
    }
}
