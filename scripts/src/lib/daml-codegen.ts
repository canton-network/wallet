// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { execSync } from 'child_process'
import * as fs from 'fs'
import { tmpdir } from 'os'
import * as path from 'path'
import { pipeline } from 'stream/promises'
import zlib from 'zlib'

import * as tar from 'tar-fs'

import {
    CANTON_TRAFFIC_CREDIT_DAR,
    downloadWithRetry,
    ensureDir,
    info,
    warn,
    error,
    getRepoRoot,
    verifyFileIntegrity,
} from './utils.ts'

const CANTON_TRAFFIC_CREDIT_DAR_FILE = 'canton-api-traffic-credit-v1-1.0.0.dar'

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

/**
 * Returns the path of Canton's published `canton-api-traffic-credit-v1` DAR
 */
export async function ensureCantonTrafficCreditDar(): Promise<string> {
    const { cantonVersion, hash } = CANTON_TRAFFIC_CREDIT_DAR
    const darDir = path.join(
        getRepoRoot(),
        'damljs/canton-api-traffic-credit-v1'
    )
    const darPath = path.join(darDir, CANTON_TRAFFIC_CREDIT_DAR_FILE)

    if (await verifyFileIntegrity(darPath, hash)) return darPath

    const url = `https://www.canton.io/releases/canton-open-source-${cantonVersion}.tar.gz`
    const downloadDir = fs.mkdtempSync(path.join(tmpdir(), 'canton-'))
    try {
        const tarball = path.join(downloadDir, 'canton.tar.gz')
        console.log(
            info(
                `Downloading ${url} to extract ${CANTON_TRAFFIC_CREDIT_DAR_FILE}...`
            )
        )
        await downloadWithRetry(url, tarball)

        await ensureDir(darDir)
        const darEntrySuffix = `/dars/${CANTON_TRAFFIC_CREDIT_DAR_FILE}`
        await pipeline(
            fs.createReadStream(tarball),
            zlib.createGunzip(),
            tar.extract(darDir, {
                map: (header) =>
                    header.name.endsWith(darEntrySuffix)
                        ? { ...header, name: CANTON_TRAFFIC_CREDIT_DAR_FILE }
                        : header,
                ignore: (_name, header) =>
                    header?.name !== CANTON_TRAFFIC_CREDIT_DAR_FILE,
            })
        )
    } finally {
        fs.rmSync(downloadDir, { recursive: true, force: true })
    }

    if (!(await verifyFileIntegrity(darPath, hash))) {
        throw new Error(
            `${CANTON_TRAFFIC_CREDIT_DAR_FILE} extracted from ${url} does not match the pinned hash ${hash}`
        )
    }
    return darPath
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
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
        const stdout = err.stdout?.toString() || ''
        const stderr = err.stderr?.toString() || ''
        const combinedOutput = stdout + stderr

        if (stdout) console.log(stdout)
        if (stderr) console.error(stderr)

        // `dpm` reports a missing SDK as SDK_NOT_INSTALLED and tells us which
        // version to install; recover from that automatically.
        const installMatch = combinedOutput.includes('SDK_NOT_INSTALLED')
            ? combinedOutput.match(/via\s+'dpm install ([^']+)'/)
            : null

        if (!installMatch?.[1]) {
            throw err
        }

        const version = installMatch[1]
        console.log(warn(`SDK not installed, installing version ${version}...`))
        try {
            execSync(`dpm install ${version}`, {
                cwd: workingDir,
                stdio: 'inherit',
            })
            console.log(info('SDK installed, retrying build...'))
            execSync('dpm build', { cwd: workingDir, stdio: 'inherit' })
        } catch (installErr) {
            console.error(
                error(
                    `Failed to install SDK or retry build: ${String(installErr)}`
                )
            )
            throw installErr
        }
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
