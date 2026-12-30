// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { build, type Plugin } from 'vite'

const QUERY = '?bundled-script'

/**
 * Resolves `import script from './entry.ts?bundled-script'` to the source of a
 * self-contained classic script: the entry bundled with all its imports. It is
 * for documents created at runtime, such as a popup's blob URL, which can't
 * resolve imports and for which consumers should not have to host a file.
 */
export function bundledScript(): Plugin {
    let mode: string
    let conditions: string[]

    return {
        name: 'bundled-script',
        enforce: 'pre',
        configResolved(config) {
            mode = config.mode
            conditions = config.resolve.conditions
        },
        load: {
            filter: { id: /\?bundled-script$/ },
            async handler(id) {
                const entry = id.slice(0, -QUERY.length)
                const result = await build({
                    configFile: false,
                    logLevel: 'warn',
                    mode,
                    resolve: { conditions },
                    // Library builds leave this to the consumer's bundler
                    define: { 'process.env.NODE_ENV': '"production"' },
                    build: {
                        write: false,
                        minify: true,
                        lib: {
                            entry,
                            formats: ['iife'],
                            name: 'BundledScript',
                        },
                    },
                })

                const outputs = Array.isArray(result) ? result : [result]
                const chunks = outputs
                    .flatMap((output) =>
                        'output' in output ? output.output : []
                    )
                    .filter((output) => output.type === 'chunk')
                const [chunk] = chunks
                if (!chunk || chunks.length > 1) {
                    throw new Error(
                        `Expected ${entry} to bundle into one script, got ${chunks.length}`
                    )
                }

                chunk.moduleIds
                    .filter((moduleId) => !moduleId.startsWith('\0'))
                    .forEach((moduleId) =>
                        this.addWatchFile(moduleId.replace(/\?.*$/, ''))
                    )
                return {
                    code: `export default ${JSON.stringify(chunk.code)}`,
                    moduleType: 'js',
                }
            },
        },
    }
}
