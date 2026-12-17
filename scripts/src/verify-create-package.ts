// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { execSync, spawn } from 'child_process'
import * as fs from 'fs'
import os from 'os'
import * as path from 'path'

import semver from 'semver'

import { serveTarball, type TarballRegistry } from './lib/tarball-registry.ts'
import { error, success, repoRoot } from './lib/utils.ts'

// Checks the starter templates the way users get them: scaffold each one
// through the packed @canton-network/create bin, then install and build the
// generated app against the packed SDKs rather than the ones on npm. Each
// package manager's `create` command must generate the same app.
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

// Async, so the registry in this process can answer while a command runs
function run(
    cmd: string,
    opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
) {
    console.log(`$ ${cmd}`)
    return new Promise<void>((resolve, reject) => {
        // No stdin, so a prompt fails instead of waiting for input
        const child = spawn(cmd, {
            shell: true,
            stdio: ['ignore', 'inherit', 'inherit'],
            ...opts,
        })
        child.on('error', reject)
        child.on('close', (code, signal) =>
            code === 0
                ? resolve()
                : reject(
                      new Error(
                          `Command failed: ${cmd} (${signal ?? `exit code ${code}`})`
                      )
                  )
        )
    })
}

function readFiles(dir: string) {
    const files = new Map<string, Buffer>()
    for (const entry of fs.readdirSync(dir, {
        recursive: true,
        withFileTypes: true,
    })) {
        if (!entry.isFile()) continue
        const file = path.join(entry.parentPath, entry.name)
        files.set(path.relative(dir, file), fs.readFileSync(file))
    }
    return files
}

function assertSameFiles(
    label: string,
    expectedDir: string,
    actualDir: string
) {
    const expected = readFiles(expectedDir)
    const actual = readFiles(actualDir)
    const differing = [...new Set([...expected.keys(), ...actual.keys()])]
        .filter((file) => {
            const [a, b] = [expected.get(file), actual.get(file)]
            return !a || !b || !a.equals(b)
        })
        .sort()
    if (differing.length > 0) {
        throw new Error(
            `${label} generated a different app than the packed bin. Differing files: ${differing.join(', ')}`
        )
    }
}

type CreateContext = { registryUrl: string; cache: string }

/**
 * How each package manager runs `create @canton-network`. Each one points
 * only the create package at the local registry where it can. bun and Yarn
 * Berry take no per-scope registry from the environment, and `yarn dlx`
 * ignores the working directory's `.yarnrc.yml` outside a project, so they use
 * the local registry for everything and it forwards other packages to npm.
 * yarn and bun aren't set up in CI, so npx fetches pinned majors of them.
 */
const packageManagers: {
    name: string
    command: (cache: string) => string
    env?: (context: CreateContext) => NodeJS.ProcessEnv
    // Writes `.npmrc` with the scope's registry in the working directory
    npmrc?: true
}[] = [
    {
        name: 'npm',
        command: () => 'npm create',
        env: ({ cache }) => ({ npm_config_cache: cache }),
        npmrc: true,
    },
    {
        name: 'pnpm',
        command: (cache) => `pnpm --config.cache-dir="${cache}" create`,
        npmrc: true,
    },
    {
        // `yarn create` adds the package globally first, so the global folder
        // must be a throwaway one too. yarn 1 reads `.npmrc` only from the
        // home directory for global commands, but takes npm_config_ variables.
        name: 'yarn 1',
        command: (cache) =>
            `npx --yes yarn@1 --cache-folder "${path.join(cache, 'cache')}" --global-folder "${path.join(cache, 'global')}" --non-interactive create`,
        env: ({ registryUrl }) => ({
            'npm_config_@canton-network:registry': `${registryUrl}/`,
        }),
    },
    {
        name: 'yarn 4',
        command: () => 'npx --yes --package @yarnpkg/cli-dist@4 yarn create',
        env: ({ registryUrl, cache }) => ({
            YARN_NPM_REGISTRY_SERVER: registryUrl,
            YARN_UNSAFE_HTTP_WHITELIST: '127.0.0.1',
            YARN_GLOBAL_FOLDER: cache,
            YARN_ENABLE_TELEMETRY: '0',
            // Yarn 4 holds back versions published in the last day by default,
            // which the local registry's version always is
            YARN_NPM_MINIMAL_AGE_GATE: '0',
        }),
    },
    {
        name: 'bun',
        command: () => 'npx --yes bun@1 create',
        env: ({ registryUrl, cache }) => ({
            BUN_CONFIG_REGISTRY: `${registryUrl}/`,
            BUN_INSTALL_CACHE_DIR: cache,
        }),
    },
]

/** Runs `<manager> create` against the packed package, served as a registry */
async function createWith(
    manager: (typeof packageManagers)[number],
    template: string,
    tmpDir: string,
    registryUrl: string
) {
    const slug = manager.name.replace(/\W+/g, '-')
    const workDir = path.join(tmpDir, `${slug}-create-${template}`)
    fs.mkdirSync(workDir)
    if (manager.npmrc) {
        fs.writeFileSync(
            path.join(workDir, '.npmrc'),
            `@canton-network:registry=${registryUrl}/\n`
        )
    }
    // A clean cache for each run, so the package is looked up in the registry
    const cache = path.join(tmpDir, `${slug}-cache-${template}`)
    await run(
        `${manager.command(cache)} @canton-network ${template} ${template}`,
        {
            cwd: workDir,
            env: { ...process.env, ...manager.env?.({ registryUrl, cache }) },
        }
    )
    return path.join(workDir, template)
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

async function verifyTemplate(
    template: string,
    tmpDir: string,
    tarballs: Map<string, Tarball>,
    registry: TarballRegistry
) {
    const create = tarballs.get(createPackage)!
    const appDir = path.join(tmpDir, template)

    await run(
        `npx --yes --package "${create.path}" create ${template} ${template}`,
        { cwd: tmpDir }
    )
    // npm drops .gitignore files when packing, so the CLI restores it from _gitignore
    if (!fs.existsSync(path.join(appDir, '.gitignore'))) {
        throw new Error(`${template}: the generated app has no .gitignore`)
    }

    // Compare before the install and build add files to the app
    for (const manager of packageManagers) {
        const label = `${manager.name} create ${template}`
        const lookups = registry.lookups
        const created = await createWith(
            manager,
            template,
            tmpDir,
            registry.url
        )
        // Once published, the real package would also pass for a bad .npmrc
        if (registry.lookups === lookups) {
            throw new Error(
                `${label} did not install the packed package from the local registry`
            )
        }
        assertSameFiles(label, appDir, created)
    }

    useTarballs(template, appDir, tarballs)
    await run('npm install --no-audit --no-fund', { cwd: appDir })
    await run('npm run build', { cwd: appDir })
}

async function main() {
    const tmpDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'create-package-test-')
    )
    try {
        const tarballDir = path.join(tmpDir, 'tarballs')
        await run(
            `pnpm nx run-many --tui=false -t flatpack -p ${packages.join(',')}`,
            {
                cwd: repoRoot,
                env: { ...process.env, FLATPACK_OUTDIR: tarballDir },
            }
        )

        const tarballs = readTarballs(tarballDir)
        const create = tarballs.get(createPackage)
        const templates = create?.manifest.createConfig?.templates ?? []
        if (!create || templates.length === 0) {
            throw new Error(`No templates in the packed ${createPackage}`)
        }
        const registry = await serveTarball(create.path, create.manifest)
        try {
            for (const { name } of templates) {
                console.log(`Verifying the ${name} template...`)
                await verifyTemplate(name, tmpDir, tarballs, registry)
            }
        } finally {
            await registry.close()
        }
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
    }
    console.log(success('Starter template tests completed successfully'))
}

main().catch((err: unknown) => {
    console.error(error(err instanceof Error ? err.message : String(err)))
    process.exit(1)
})
