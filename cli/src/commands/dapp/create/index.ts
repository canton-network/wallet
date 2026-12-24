// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createDapp,
    dappDirectory,
    dappTemplateNames,
    dappTemplates,
} from '@canton-network/create'
import { prompt } from '@optique/clack'
import { choice, merge, message, object, option } from '@optique/core'
import { defineCommand } from '@optique/discover'

import { logger, loggingParser } from '../../../logger.ts'

const dappTemplate = prompt(
    option('--template', choice(dappTemplates, { metavar: 'TEMPLATE' }), {
        description: message`The dApp starter template.`,
    }),
    {
        type: 'select',
        message: 'Which dApp template should be used?',
        options: dappTemplates.map((template) => ({
            value: template,
            label: dappTemplateNames[template],
        })),
    }
)

export default defineCommand({
    path: ['dapp', 'create'],
    parser: merge(
        object({ template: dappTemplate, directory: dappDirectory() }),
        loggingParser
    ),
    metadata: {
        brief: message`Create dApp UI template.`,
    },
    async handler({ template, directory }) {
        logger.debug(`Creating ${template} dApp template`)

        try {
            await createDapp(template, directory)
            logger.info(
                `Created the ${dappTemplateNames[template]} dApp in ${directory}`
            )
        } catch (error) {
            logger.error(
                `Failed to create dApp: ${error instanceof Error ? error.message : String(error)}`
            )
            process.exitCode = 1
        }
    },
})
