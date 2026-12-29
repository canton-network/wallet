// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { execSync } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'

import {
    info,
    error,
    getRepoRoot,
    type Network,
    DAML_RELEASE_VERSION,
} from './utils.ts'

/**
 * Returns the directory containing the DARs shipped with localnet, fetching localnet if needed.
 */
export function ensureLocalnetDars(): string {
    const repoRoot = getRepoRoot()
    const darsDir = path.join(repoRoot, '.localnet/dars')

    if (!fs.existsSync(darsDir)) {
        execSync('pnpm script:fetch:localnet', {
            cwd: repoRoot,
            stdio: 'inherit',
        })
    }

    return darsDir
}

export function ensureCantonDars(network: Network): string {
    const repoRoot = getRepoRoot()
    const darsDir = path.join(repoRoot, `.canton/${network}/dars`)

    if (!fs.existsSync(darsDir)) {
        execSync(`pnpm script:fetch:canton --network=${network}`, {
            cwd: repoRoot,
            stdio: 'inherit',
        })
    }

    return darsDir
}

/**
 * Run `dpm build` in the specified directory.
 *
 * Needed for Daml packages whose sources live in this repo (as opposed to the
 * pre-built DARs shipped with localnet), so a DAR exists before codegen runs.
 * If the required SDK is missing, it is installed and the build is retried.
 */
export function runDamlBuild(workingDir: string): void {
    const damlYamlPath = path.join(workingDir, 'daml.yaml')
    if (!fs.existsSync(damlYamlPath)) {
        throw new Error(`Missing daml.yaml in Daml project: ${damlYamlPath}`)
    }

    console.log(info(`Running "dpm build" in ${workingDir}...`))
    try {
        const output = execSync('dpm build', {
            cwd: workingDir,
            encoding: 'utf-8',
        })
        console.log(output)
        // oxlint-disable-next-line typescript/no-explicit-any
    } catch (err: any) {
        const stdout = err.stdout?.toString() || ''
        const stderr = err.stderr?.toString() || ''
        const combinedOutput = stdout + stderr

        if (stdout) console.log(stdout)
        if (stderr) console.error(stderr)

        const installMatch = combinedOutput.includes('SDK_NOT_INSTALLED')
            ? combinedOutput.match(/via\s+'dpm install ([^']+)'/)
            : null
        if (installMatch) {
            console.error(
                'Ensure version specified in sdk-version matched DAML_RELEASE_VERSION from version-config.json!',
                {
                    sdkVersion: installMatch[1],
                    versionConfig: DAML_RELEASE_VERSION,
                }
            )
        }
        // Otherwise codegen would go on with a DAR left by an earlier build.
        throw new Error(`"dpm build" failed in ${workingDir}`, { cause: err })
    }
}

/**
 * Remove the `@daml.js/*` packages a previous codegen run wrote into `outputRoot`.
 *
 * `dpm codegen-js` only overwrites the packages it emits, so a module that was
 * renamed or dropped keeps its stale directory and is still picked up by
 * consumers bundling the whole output. Projects whose sources live next to the
 * generated packages cannot simply delete the output root, so only directories
 * holding a generated package are removed.
 */
export function cleanGeneratedDamlJsPackages(outputRoot: string): void {
    if (!fs.existsSync(outputRoot)) return

    for (const entry of fs.readdirSync(outputRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue

        const packageJsonPath = path.join(
            outputRoot,
            entry.name,
            'package.json'
        )
        if (!fs.existsSync(packageJsonPath)) continue

        const { name } = JSON.parse(fs.readFileSync(packageJsonPath, 'utf-8'))
        if (typeof name === 'string' && name.startsWith('@daml.js/')) {
            fs.rmSync(path.join(outputRoot, entry.name), {
                recursive: true,
                force: true,
            })
        }
    }
}

/**
 * Run dpm codegen js for one or more DAR files
 * Generates JavaScript/TypeScript bindings for the DARs and all their dependencies
 */
export function runDamlCodegen(options: {
    workingDir: string
    darFileNames: string[]
    outputDir?: string
}): void {
    const { darFileNames, workingDir, outputDir = '.' } = options

    const darPaths = darFileNames.map((darFileName) => {
        const darCandidates = [
            path.join(workingDir, darFileName),
            path.join(workingDir, '.daml', 'dist', darFileName),
        ]
        const darPath = darCandidates.find((candidate) =>
            fs.existsSync(candidate)
        )

        if (!darPath) {
            throw new Error(
                `DAR file not found. Checked: ${darCandidates.join(', ')}`
            )
        }

        return path.relative(workingDir, darPath)
    })

    console.log(info('Running "dpm codegen-js"...'))
    try {
        execSync(
            `dpm codegen-js ${darPaths.map((p) => `"${p}"`).join(' ')} -o "${outputDir}"`,
            {
                cwd: workingDir,
                stdio: 'inherit',
            }
        )
        console.log(info('Codegen completed.'))
    } catch (err) {
        console.error(error(`Error running dpm codegen js: ${String(err)}`))
        throw err
    }
}
