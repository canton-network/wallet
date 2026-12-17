// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { execSync, spawn } from 'child_process'
import * as fs from 'fs'
import { createServer } from 'net'
import os from 'os'
import * as path from 'path'

import semver from 'semver'

import { serveTarball, type TarballRegistry } from './lib/tarball-registry.ts'
import { error, success, repoRoot } from './lib/utils.ts'

// Checks the starter templates the way users get them: scaffold each one
// through the packed @canton-network/create bin, then install, build and start
// the generated app against the packed SDKs rather than the ones on npm. Each
// package manager's `create` command must generate the same app. Vite+ reads
// the package's createConfig instead of running the bin and adapts the app to
// itself, so its app is installed, built and started on its own.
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

// yarn, bun and Vite+ aren't set up in CI, so npx downloads them. Exact
// versions keep a new release from changing CI unreviewed: bump them on
// purpose, to versions at least a day old like the workspace's
// minimumReleaseAge.
const tools = {
    yarn1: 'yarn@1.22.22',
    yarn4: '@yarnpkg/cli-dist@4.19.0',
    bun: 'bun@1.4.5',
    vitePlus: 'vite-plus@1.11.0',
}

/**
 * How each package manager runs `create @canton-network`. Each one points
 * only the create package at the local registry where it can. bun and Yarn
 * Berry take no per-scope registry from the environment, and `yarn dlx`
 * ignores the working directory's `.yarnrc.yml` outside a project, so they use
 * the local registry for everything and it forwards other packages to npm.
 *
 * Commands run through `/bin/sh`, which is dash on Linux. dash drops
 * environment variables whose names aren't shell identifiers, such as
 * `npm_config_@scope:registry`, so `env` must only use names like `A_B`.
 */
const packageManagers: {
    name: string
    command: (cache: string) => string
    env?: (context: CreateContext) => NodeJS.ProcessEnv
    // Writes `.npmrc` with the scope's registry in the working directory
    npmrc?: true
    // Writes `yarnrc` with the scope's registry in the cache, for yarn 1
    yarnrc?: true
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
        // home directory for global commands, its scoped registry variable
        // isn't a valid name for dash, and `--registry` loses to npm's default
        // registry, so the scope's registry comes from a `yarnrc` file.
        name: 'yarn 1',
        command: (cache) =>
            `npx --yes ${tools.yarn1} --cache-folder "${path.join(cache, 'cache')}" --global-folder "${path.join(cache, 'global')}" --use-yarnrc "${path.join(cache, 'yarnrc')}" --non-interactive create`,
        yarnrc: true,
    },
    {
        name: 'yarn 4',
        command: () => `npx --yes --package ${tools.yarn4} yarn create`,
        env: ({ registryUrl, cache }) => ({
            YARN_NPM_REGISTRY_SERVER: registryUrl,
            YARN_UNSAFE_HTTP_WHITELIST: '127.0.0.1',
            YARN_GLOBAL_FOLDER: cache,
            YARN_ENABLE_TELEMETRY: '0',
            // Yarn 4 holds back versions published in the last day, which the
            // local registry's version always is. Exempt only that package:
            // Yarn resolves every other package through the local registry
            // too, and those keep the age gate.
            YARN_NPM_PREAPPROVED_PACKAGES: createPackage,
        }),
    },
    {
        name: 'bun',
        command: () => `npx --yes ${tools.bun} create`,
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
    if (manager.yarnrc) {
        fs.mkdirSync(cache)
        fs.writeFileSync(
            path.join(cache, 'yarnrc'),
            `"@canton-network:registry" "${registryUrl}/"\n`
        )
    }
    await run(
        `${manager.command(cache)} @canton-network ${template} ${template}`,
        {
            cwd: workDir,
            env: { ...process.env, ...manager.env?.({ registryUrl, cache }) },
        }
    )
    return path.join(workDir, template)
}

/** Finds a free local port for the dev server */
function freePort() {
    return new Promise<number>((resolve, reject) => {
        const server = createServer()
        server.on('error', reject)
        server.listen(0, '127.0.0.1', () => {
            const address = server.address()
            server.close(() =>
                typeof address === 'object' && address
                    ? resolve(address.port)
                    : reject(new Error('No free port'))
            )
        })
    })
}

async function fetchOk(url: string) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${url} returned ${response.status}`)
    return response.text()
}

/** How to install, build and start a generated app */
type AppCommands = {
    install: string
    build: string
    /** Runs the `dev` script, followed by the dev server's arguments */
    dev: string
}

const npmCommands: AppCommands = {
    install: 'npm install --no-audit --no-fund',
    build: 'npm run build',
    dev: 'npm run dev --',
}

const vitePlus = `npx --yes --package ${tools.vitePlus} vp`

// The Vite+ app pins its npm version in devEngines, which the local npm (and
// so npx) refuses but `vp` downloads. `vp create` installs it into the app.
const appVitePlus = path.join('node_modules', '.bin', 'vp')
const vitePlusCommands: AppCommands = {
    install: `${appVitePlus} install`,
    build: `${appVitePlus} run build`,
    dev: `${appVitePlus} run dev`,
}

/**
 * Runs the app's `dev` script and checks it serves the page and compiles the
 * entry module its index.html loads, as a browser opening the app would.
 */
async function assertDevServerStarts(
    label: string,
    appDir: string,
    dev: string
) {
    const indexHtml = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8')
    const entry = indexHtml.match(/<script type="module" src="([^"]+)"/)?.[1]
    if (!entry) throw new Error(`${label}: index.html has no entry module`)

    const port = await freePort()
    const url = `http://127.0.0.1:${port}`
    const cmd = `${dev} --host 127.0.0.1 --port ${port} --strictPort`
    console.log(`$ ${cmd}`)
    // Its own process group, so stopping it also stops the server under npm
    const child = spawn(cmd, {
        cwd: appDir,
        shell: true,
        detached: true,
        stdio: ['ignore', 'inherit', 'inherit'],
    })
    let exited = false
    child.on('exit', () => (exited = true))
    try {
        const deadline = Date.now() + 60_000
        let html: string | undefined
        while (html === undefined) {
            if (exited) throw new Error(`${label}: the dev server exited`)
            if (Date.now() > deadline) {
                throw new Error(`${label}: the dev server did not start`)
            }
            html = await fetchOk(url).catch(() => undefined)
            if (html === undefined) {
                await new Promise((resolve) => setTimeout(resolve, 500))
            }
        }
        if (!html.includes(entry)) {
            throw new Error(`${label}: the served page does not load ${entry}`)
        }
        await fetchOk(new URL(entry, url).href)
        console.log(`${label}: the dev server serves ${entry}`)
    } finally {
        if (!exited && child.pid) process.kill(-child.pid, 'SIGTERM')
    }
}

/** Installs the app against the packed SDKs, then builds and starts it */
async function buildAndStart(
    label: string,
    appDir: string,
    tarballs: Map<string, Tarball>,
    commands = npmCommands
) {
    useTarballs(label, appDir, tarballs)
    await run(commands.install, { cwd: appDir })
    await run(commands.build, { cwd: appDir })
    await assertDevServerStarts(label, appDir, commands.dev)
}

/**
 * Runs `vp create @canton-network:<template>`. Besides copying the starter,
 * Vite+ rewrites its config and scripts for itself, formats it and installs
 * its dependencies, so the result is checked by building it, not by
 * comparing it.
 */
async function createWithVitePlus(
    template: string,
    tmpDir: string,
    registryUrl: string
) {
    const workDir = path.join(tmpDir, `vp-create-${template}`)
    fs.mkdirSync(workDir)
    fs.writeFileSync(
        path.join(workDir, '.npmrc'),
        `@canton-network:registry=${registryUrl}/\n`
    )
    const cache = path.join(tmpDir, `vp-cache-${template}`)
    await run(
        `${vitePlus} create @canton-network:${template} --directory ${template} --package-manager npm --no-interactive --no-git --no-hooks --no-agent --no-editor`,
        { cwd: workDir, env: { ...process.env, npm_config_cache: cache } }
    )
    const appDir = path.join(workDir, template)
    // package.json and index.html are read by the install and dev server checks
    if (!fs.existsSync(path.join(appDir, '.gitignore'))) {
        throw new Error(`vp create ${template}: the app has no .gitignore`)
    }
    return appDir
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
    label: string,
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
                    `${label} depends on ${name}, which is not packed. Add it to packages in verify-create-package.ts.`
                )
            }
            const { version } = tarball.manifest
            const releaseVersion = semver.coerce(version)?.version ?? version
            if (!semver.satisfies(releaseVersion, range)) {
                throw new Error(
                    `${label} pins ${name}@${range}, which the packed ${version} does not satisfy. Update the starter's package.json.`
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

    await buildAndStart(template, appDir, tarballs)

    const lookups = registry.lookups
    const vpApp = await createWithVitePlus(template, tmpDir, registry.url)
    if (registry.lookups === lookups) {
        throw new Error(
            `vp create ${template} did not install the packed package from the local registry`
        )
    }
    await buildAndStart(
        `vp create ${template}`,
        vpApp,
        tarballs,
        vitePlusCommands
    )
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
