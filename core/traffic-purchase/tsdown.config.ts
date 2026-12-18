// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { resolve } from 'node:path'

import { esmExternalRequirePlugin } from 'rolldown/plugins'
import { defineConfig } from 'tsdown'

import { base } from '../../tsdown.base.ts'

export default defineConfig({
    ...base,
    // `paymaster` is a separate entry: it is Node-only (`node:http`), and the
    // main entry must stay usable in a browser.
    entry: { index: 'src/index.ts', paymaster: 'src/paymaster/index.ts' },
    tsconfig: 'tsconfig.lib.json',
    alias: {
        '@daml.js': resolve(
            import.meta.dirname,
            '../../damljs/traffic-purchase-models'
        ),
    },
    // The generated packages only have `main`, which the neutral platform ignores
    inputOptions: { resolve: { mainFields: ['main'] } },
    plugins: [
        esmExternalRequirePlugin({
            external: ['@daml/types', '@mojotech/json-type-validation'],
        }),
    ],
    dts: true,
})
