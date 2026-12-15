// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'vitest/config'

import { browserProject, coverage } from '../../vitest.base.ts'

export default defineConfig({
    test: {
        coverage: {
            ...coverage(),
            include: ['src/**/*.{ts,tsx}'],
        },
        projects: [
            {
                ...browserProject({ include: ['src/**/*.test.{ts,tsx}'] }),
                // Pre-bundled at startup, so Vite doesn't reload the page
                // mid-run when a test first imports them.
                optimizeDeps: {
                    include: [
                        'react',
                        'react/jsx-dev-runtime',
                        'react-dom/client',
                    ],
                },
            },
        ],
    },
})
