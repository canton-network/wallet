// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'tsdown'

import { base } from '../../tsdown.base.ts'

export default defineConfig({
    ...base,
    entry: ['src/index.ts'],
    // The hooks run only in the browser, so React Server Components frameworks
    // must load them on the client.
    banner: "'use client'",
})
