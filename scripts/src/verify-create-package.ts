// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { execSync } from 'child_process'
import * as fs from 'fs'
import os from 'os'
import * as path from 'path'

import semver from 'semver'

import { error, success, repoRoot } from './lib/utils.ts'

// Checks the starter templates the way users get them: scaffold each one
// through the packed @canton-network/create bin, then install and build the
// generated app against the packed SDKs rather than the ones on npm.
const createPackage = '@canton-network/create'
const packages = [
    createPackage,
    '@canton-network/dapp-sdk',
    '@canton-network/dapp-sdk-react',
]
const dependencyFields = ['dependencies', 'devDependencies'] as const

type Manifest = {
    name: string
    version: string
    createConfig?: { templates: { name: string }[] }
} & Partial<Record<(typeof dependencyFields)[number], Record<string, string>>>

type Tarball = { path: string; manifest: Manifest }

function run(
    cmd: string,
    opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
) {
    console.log(`$ ${cmd}`)
    // No stdin, so a prompt fails instead of waiting for input
    execSync(cmd, { stdio: ['ignore', 'inherit', 'inherit'], ...opts })
}

function readTarballs(dir: string): Map<string, Tarball> {
    const tarballs = new Map<string, Tarball>()
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.tgz'))) {
        const tarballPath = path.join(dir, file)
        const manifest: Manifest = JSON.parse(
            execSync(`tar -xzOf "${tarballPath}" package/package.json`, {
                encoding: 'utf8',
            })
        )
        tarballs.set(manifest.name, { path: tarballPath, manifest })
    }
    return tarballs
}

/** Points the app's Canton Network dependencies at the packed tarballs */
function useTarballs(
    template: string,
    appDir: string,
    tarballs: Map<string, Tarball>
) {
    const manifestPath = path.join(appDir, 'package.json')
    const manifest: Manifest & { overrides?: Record<string, string> } =
        JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

    const direct = new Set<string>()
    for (const field of dependencyFields) {
        const dependencies = manifest[field] ?? {}
        for (const [name, range] of Object.entries(dependencies)) {
            if (!name.startsWith('@canton-network/')) continue
            const tarball = tarballs.get(name)
            if (!tarball) {
                throw new Error(
                    `${template} depends on ${name}, which is not packed. Add it to packages in verify-create-package.ts.`
                )
            }
            const { version } = tarball.manifest
            if (!semver.satisfies(version, range)) {
                throw new Error(
                    `${template} pins ${name}@${range}, which the packed ${version} does not satisfy. Update the starter's package.json.`
                )
            }
            dependencies[name] = `file:${tarball.path}`
            direct.add(name)
        }
    }

    // The SDKs depend on exact versions of other workspace packages, which
    // may not be published yet
    const overrides = [...tarballs]
        .filter(([name]) => name !== createPackage && !direct.has(name))
        .map(([name, { path }]) => [name, `file:${path}`])
    manifest.overrides = {
        ...manifest.overrides,
        ...Object.fromEntries(overrides),
    }

    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 4) + '\n')
}

function verifyTemplate(
    template: string,
    tmpDir: string,
    tarballs: Map<string, Tarball>
) {
    const create = tarballs.get(createPackage)!
    const appDir = path.join(tmpDir, template)

    run(`npx --yes --package "${create.path}" create ${template} ${template}`, {
        cwd: tmpDir,
    })
    // npm drops .gitignore files when packing, so the CLI restores it from _gitignore
    if (!fs.existsSync(path.join(appDir, '.gitignore'))) {
        throw new Error(`${template}: the generated app has no .gitignore`)
    }

    useTarballs(template, appDir, tarballs)
    run('npm install --no-audit --no-fund', { cwd: appDir })
    run('npm run build', { cwd: appDir })
}

function main() {
    const tmpDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'create-package-test-')
    )
    try {
        const tarballDir = path.join(tmpDir, 'tarballs')
        run(
            `pnpm nx run-many --tui=false -t flatpack -p ${packages.join(',')}`,
            {
                cwd: repoRoot,
                env: { ...process.env, FLATPACK_OUTDIR: tarballDir },
            }
        )

        const tarballs = readTarballs(tarballDir)
        const templates =
            tarballs.get(createPackage)?.manifest.createConfig?.templates ?? []
        if (templates.length === 0) {
            throw new Error(`No templates in the packed ${createPackage}`)
        }
        for (const { name } of templates) {
            console.log(`Verifying the ${name} template...`)
            verifyTemplate(name, tmpDir, tarballs)
        }
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
    }
    console.log(success('Starter template tests completed successfully'))
}

try {
    main()
} catch (err) {
    console.error(error(err instanceof Error ? err.message : String(err)))
    process.exit(1)
}
