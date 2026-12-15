// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from 'node:child_process'

import { message } from '@optique/core'
import { defineCommand } from '@optique/discover'

import { findMan } from '../../findMan.ts'
import { logger, loggingParser } from '../../logger.ts'

export default defineCommand({
    path: ['man'],
    parser: loggingParser,
    metadata: {
        brief: message`Display man page`,
    },
    async handler() {
        const { file } = findMan()
        logger.debug(`Opening ${file}`)
        const result = spawnSync('man', [file], { stdio: 'inherit' })
        if (result.error) {
            logger.error(`Cannot run man: ${result.error.message}`)
            process.exitCode = 1
        } else if (result.status !== 0) {
            process.exitCode = result.status ?? 1
        }
    },
})
