// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { existsSync } from 'fs'
import * as path from 'path'

import { installDPM } from './install-dpm.ts'
import {
    ensureCantonDars,
    ensureLocalnetDars,
    runDamlCodegen,
} from './lib/daml-codegen.ts'
import { getRepoRoot, info, warn } from './lib/utils.ts'

const defaultLocalnetDarFiles = [
    'splice-test-token-v1-1.0.0',
    'splice-token-test-trading-app-1.0.0',
    'splice-test-token-v2-1.0.0',
]

const defaultCantonDarFiles = ['canton-api-traffic-credit-v1-1.0.0']

const codegenOutputDir = (darFile: string) =>
    darFile.replace(/-\d*\.\d*\.\d*$/, '')

const repoRoot = getRepoRoot()

/**
 * Installs DPM, ensures localnet DAR artifacts exist, and runs DAML codegen
 * for configured DAR packages.
 *
 */
async function main() {
    const isCi = process.env.CI === 'true'
    const forceCodegen = process.env.FORCE_TEST_TOKEN_CODEGEN === 'true'

    const darDir = (file: string) => path.join('damljs', codegenOutputDir(file))

    if (
        isCi &&
        !forceCodegen &&
        [...defaultLocalnetDarFiles, ...defaultCantonDarFiles].every((file) =>
            existsSync(darDir(file))
        )
    ) {
        console.log(
            info(
                `CI detected and generated codegen artifacts already exist. Skipping DPM install and codegen.`
            )
        )
        console.log(
            info(
                'Set FORCE_TEST_TOKEN_CODEGEN=true to force regeneration in CI.'
            )
        )
        return
    }

    if (isCi && !forceCodegen) {
        console.log(
            warn(
                `CI detected but codegen is missing; proceeding with DPM install and codegen.`
            )
        )
    }

    await installDPM()

    const localnetDarsDir = ensureLocalnetDars()
    const cantonDarsDir = ensureCantonDars('devnet')

    await Promise.all(
        [
            {
                workingDir: localnetDarsDir,
                darFileNames: defaultLocalnetDarFiles,
            },
            {
                workingDir: cantonDarsDir,
                darFileNames: defaultCantonDarFiles,
            },
        ].flatMap(({ workingDir, darFileNames }) =>
            darFileNames.map(async (file) => {
                const options = {
                    workingDir,
                    darFileNames: [`${file}.dar`],
                    outputDir: path.join(repoRoot, darDir(file)),
                }
                console.info(
                    'Producing codegen with following properties:',
                    options
                )
                return runDamlCodegen(options)
            })
        )
    )
}

void main()
