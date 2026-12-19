// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { resolve } from 'node:path'

import { defineConfig } from 'tsdown'

import { base } from '../../tsdown.base.ts'
import { prepareTemplates } from './src/prepare-templates.ts'

export default defineConfig({
    ...base,
    // `bin.ts` runs the CLI on import, so the library lives in a separate entry.
    entry: ['src/index.ts', 'src/bin.ts'],
    format: ['esm'],
    platform: 'node',
    target: 'es2022',
    hooks: {
        // Vite+ copies `createConfig.templates` as-is without running the CLI,
        // so the published starters must already be stripped.
        'build:done': ({ options }) =>
            prepareTemplates(
                resolve(options.cwd, 'src/templates'),
                resolve(options.cwd, options.outDir, 'templates')
            ),
    },
})
