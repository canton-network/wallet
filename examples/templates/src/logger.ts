// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { inspect } from 'node:util'

import { configure, getLogger, getTextFormatter } from '@logtape/logtape'
import {
    createLoggingConfig,
    loggingOptions,
    type LoggingOptionsResult,
} from '@optique/logtape'

export const logger = getLogger(['canton-network', 'create'])

/**
 * The `--debug` flag shared by every command. File output is left out, as it
 * would need `@logtape/file`.
 */
export const logging = loggingOptions({
    level: 'debug',
    output: { enabled: false },
})

const defaults: LoggingOptionsResult = {
    logLevel: 'info',
    logOutput: { type: 'console' },
}

/** Prints only the message, with string values unquoted */
const messageOnly = getTextFormatter({
    value: (value) => (typeof value === 'string' ? value : inspect(value)),
    format: ({ message }) => message,
})

/**
 * Sends `info` and below to stdout and warnings and errors to stderr.
 * Replaces any earlier configuration, so a command can apply its own flags.
 */
export async function configureLogging(options = defaults) {
    await configure(
        await createLoggingConfig(
            options,
            {
                formatter: messageOnly,
                streamResolver: (level) =>
                    level === 'warning' ||
                    level === 'error' ||
                    level === 'fatal'
                        ? 'stderr'
                        : 'stdout',
            },
            {
                reset: true,
                loggers: [
                    {
                        category: ['logtape', 'meta'],
                        lowestLevel: 'warning',
                        sinks: ['default'],
                        parentSinks: 'override',
                    },
                ],
            }
        )
    )
}
