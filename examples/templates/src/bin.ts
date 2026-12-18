#!/usr/bin/env node
// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { message } from '@optique/core'
import { runProgram } from '@optique/discover'

import commands from './cli/index.ts'
import { configureLogging, logger } from './logger.ts'

// Until a command applies its own flags, so early failures are still shown.
await configureLogging()

await runProgram({
    commands,
    metadata: {
        name: 'create',
        brief: message`Create wallet-specific app from starter templates.`,
    },
}).catch((error: unknown) => {
    // As a property, so braces in the message aren't read as placeholders.
    logger.error('{error}', {
        error: error instanceof Error ? error.message : error,
    })
    process.exitCode = 1
})
