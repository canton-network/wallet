// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { prompt } from '@optique/clack'
import { argument, message, text } from '@optique/core'
import { path } from '@optique/run/valueparser'

import { copyTemplate } from '../copy-template.ts'

export const dappTemplates = ['vue', 'react'] as const

export type DappTemplate = (typeof dappTemplates)[number]

export const dappTemplateNames: Record<DappTemplate, string> = {
    vue: 'Vue',
    react: 'React',
}

const defaultDirectory = 'my-canton-app'

/** Prompts only when both ends are a terminal, so piped and CI runs never wait */
const isInteractive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY)

/**
 * Positional `DIRECTORY` argument that prompts in a terminal and falls back to
 * `my-canton-app` in non-interactive use.
 *
 * @param label What is being created, used in the help text and prompt.
 */
export function dappDirectory(label = 'dApp') {
    return prompt(
        argument(path({ metavar: 'DIRECTORY' }), {
            description: message`A new or empty directory for the ${text(label)}.`,
        }),
        {
            type: 'text',
            message: `Where should the ${label} be created?`,
            initialValue: defaultDirectory,
            when: isInteractive,
            otherwise: defaultDirectory,
        }
    )
}

export function createDapp(template: DappTemplate, directory: string) {
    return copyTemplate(`dapp/${template}`, directory)
}
