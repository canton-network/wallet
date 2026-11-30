// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'vitest/config'

import { coverage, nodeProject } from '../../vitest.base.ts'

export default defineConfig({
    test: {
        coverage: coverage({
            // Report-only: most of the app is covered by the e2e suite instead.
            thresholds: { lines: 0, functions: 0, branches: 0, statements: 0 },
        }),
        projects: [nodeProject()],
    },
})
