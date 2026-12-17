// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { message, object } from '@optique/core'
import { defineCommand } from '@optique/discover'

import { configureLogging, logger, logging } from '../logger.ts'
import {
    createDapp,
    dappDirectory,
    dappTemplateNames,
    dappTemplates,
    type DappTemplate,
} from './parser.ts'

function dappCommand(template: DappTemplate) {
    const name = `${dappTemplateNames[template]} dApp`
    return defineCommand({
        path: [`dapp-${template}`],
        metadata: {
            brief: message`Generate ${template} dApp UI boilerplate`,
        },
        parser: object({ directory: dappDirectory(name), logging }),
        async handler({ directory, logging }) {
            await configureLogging(logging)
            logger.debug('Copying the {template} starter.', { template })
            await createDapp(template, directory)
            logger.info('Created the {name} in {directory}.', {
                name,
                directory,
            })
        },
    })
}

export default dappTemplates.map(dappCommand)
