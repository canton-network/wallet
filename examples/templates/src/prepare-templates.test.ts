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
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, expect, it } from 'vitest'

import { prepareTemplates } from './prepare-templates.ts'

const header = (years: string, eol = '\n') =>
    [
        `// Copyright (c) ${years} Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.`,
        '// SPDX-License-Identifier: Apache-2.0',
        '',
    ].join(eol)

let root: string
let source: string
let output: string

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prepare-templates-'))
    source = join(root, 'src/templates')
    output = join(root, 'dist/templates')
    await mkdir(source, { recursive: true })
})

afterEach(async () => {
    await rm(root, { recursive: true, force: true })
})

async function write(path: string, contents: string) {
    await mkdir(dirname(join(source, path)), { recursive: true })
    await writeFile(join(source, path), contents)
}

const read = (path: string) => readFile(join(output, path), 'utf8')

it.each(['2025-2026', '2025-2027', '2031'])(
    'strips a header dated %s and the blank line after it',
    async (years) => {
        await write(
            'app/src/index.ts',
            `${header(years)}\nexport const a = 1\n`
        )

        await prepareTemplates(source, output)

        expect(await read('app/src/index.ts')).toBe('export const a = 1\n')
    }
)

it('strips headers inside Vue script blocks and with CRLF line endings', async () => {
    await write(
        'app/src/App.vue',
        `<script setup lang="ts">\n${header('2025-2027')}\nconst a = 1\n</script>\n`
    )
    await write(
        'app/src/crlf.ts',
        `${header('2025-2027', '\r\n')}\r\nexport const a = 1\r\n`
    )

    await prepareTemplates(source, output)

    expect(await read('app/src/App.vue')).toBe(
        '<script setup lang="ts">\nconst a = 1\n</script>\n'
    )
    expect(await read('app/src/crlf.ts')).toBe('export const a = 1\r\n')
})

it('copies other files unchanged and leaves out generated files', async () => {
    await write('app/_gitignore', 'node_modules\n')
    await write('app/src/plain.ts', '\nexport const a = 1\n\n')
    await write('app/.DS_Store', 'ignored')
    await write('app/dist/index.js', 'ignored')
    await write('app/node_modules/dependency/index.js', 'ignored')
    await mkdir(output, { recursive: true })
    await writeFile(join(output, 'stale.txt'), 'previous build')

    await prepareTemplates(source, output)

    expect(await read('app/_gitignore')).toBe('node_modules\n')
    expect(await read('app/src/plain.ts')).toBe('\nexport const a = 1\n\n')
    expect(await readdir(output)).toEqual(['app'])
    expect((await readdir(join(output, 'app'))).sort()).toEqual([
        '_gitignore',
        'src',
    ])
})

it('removes the nx key from tsconfig files without reformatting them', async () => {
    const compilerOptions = [
        '{',
        '    "compilerOptions": {',
        '        "lib": ["ES2023", "DOM"]',
        '    },',
        '    "include": ["src"]',
    ].join('\n')
    await write(
        'app/tsconfig.json',
        `${compilerOptions},\n    "nx": {\n        "sync": {\n            "ignoredDependencies": ["@canton-network/dapp-sdk"]\n        }\n    }\n}\n`
    )

    await prepareTemplates(source, output)

    expect(await read('app/tsconfig.json')).toBe(`${compilerOptions}\n}\n`)
})

it('fails with the file and line of a header it cannot strip', async () => {
    await write(
        'app/src/index.ts',
        '// Copyright (c) 2025-2027 Canton Foundation\n// SPDX-License-Identifier: Apache-2.0\n\nexport const a = 1\n'
    )

    await expect(prepareTemplates(source, output)).rejects.toThrow(
        'Copyright headers remain in the starter templates. Update copyrightHeader in prepare-templates.ts to match them:\napp/src/index.ts:1\napp/src/index.ts:2'
    )
})
