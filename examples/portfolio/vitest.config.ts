// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'vitest/config'

import { coverage, nodeProject } from '../../vitest.base.ts'

const report = coverage({
    // Report-only for the app: the e2e suite covers the UI. The network
    // config schema is unit-tested, so keep that file's thresholds.
    thresholds: { lines: 0, functions: 0, branches: 0, statements: 0 },
})
report.thresholds = {
    lines: 0,
    functions: 0,
    branches: 0,
    statements: 0,
    'src/lib/schemas.ts': {
        lines: 80,
        functions: 75,
        branches: 60,
        statements: 80,
    },
}

export default defineConfig({
    test: {
        coverage: report,
        projects: [
            nodeProject({
                include: ['src/**/*.test.ts', '*.node.test.ts'],
            }),
        ],
    },
})
