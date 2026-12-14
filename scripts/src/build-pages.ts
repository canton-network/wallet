// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Build the GitHub Pages site into dist/pages: every app in APPS under
 * <base><name>/, a landing page linking them, and a 404 page that sends deep
 * links back to their app.
 *
 * Usage: pnpm script:build:pages [--base=/wallet/]
 */

import { execFileSync } from 'child_process'
import { rmSync, writeFileSync } from 'fs'
import path from 'path'

import { getArgValue, repoRoot } from './lib/utils.ts'

interface PagesApp {
    /** Path segment the app is served under. */
    name: string
    project: string
    dir: string
    title: string
    description: string
}

// Apps with client-side routes must restore the path the 404 page passes in
// ?redirect (see examples/portfolio/src/main.tsx).
const APPS: PagesApp[] = [
    {
        name: 'ping',
        project: '@canton-network/example-ping',
        dir: 'examples/ping',
        title: 'Ping',
        description:
            'A minimal dApp showing how to connect to a Wallet Gateway with the dApp SDK.',
    },
    {
        name: 'portfolio',
        project: '@canton-network/example-portfolio',
        dir: 'examples/portfolio',
        title: 'Portfolio',
        description:
            'A wallet portfolio dApp with holdings, transfers and allocations.',
    },
    {
        name: 'conformance',
        project: '@canton-network/tool-conformance-dapp',
        dir: 'tools/conformance-dapp',
        title: 'CIP-103 Conformance',
        description: 'Runs the CIP-103 conformance suite against a wallet.',
    },
]

const TITLE = 'Canton Network Wallet dApps'

const trimmedBase = (getArgValue('base') ?? '').replace(/^\/+|\/+$/g, '')
const base = trimmedBase ? `/${trimmedBase}/` : '/'
const outDir = path.join(repoRoot, 'dist/pages')

function pnpm(args: string[], cwd = repoRoot): void {
    execFileSync('pnpm', args, { cwd, stdio: 'inherit' })
}

function page(head: string, body: string): string {
    return `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${TITLE}</title>
        <style>
            body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 40rem; margin: 4rem auto; padding: 0 1rem; }
        </style>
        ${head}
    </head>
    <body>
        ${body}
    </body>
</html>
`
}

const landingPage = page(
    '',
    `<h1>${TITLE}</h1>
        <ul>
${APPS.map((app) => `            <li><a href="./${app.name}/">${app.title}</a>: ${app.description}</li>`).join('\n')}
        </ul>`
)

// GitHub Pages serves this for every missing path. Paths inside an app go
// back to the app's index.html, which restores them from ?redirect.
const notFoundPage = page(
    `<script>
            const base = ${JSON.stringify(base)}
            const apps = ${JSON.stringify(APPS.map((app) => app.name))}
            const [app, ...rest] = location.pathname.slice(base.length).split('/')
            const subPath = rest.join('/')
            if (location.pathname.startsWith(base) && apps.includes(app) && subPath) {
                const redirect = subPath + location.search + location.hash
                location.replace(base + app + '/?redirect=' + encodeURIComponent(redirect))
            }
        </script>`,
    `<h1>Page not found</h1>
        <p><a href="javascript:history.back()">Go back</a> · <a href="${base}">${TITLE}</a></p>`
)

rmSync(outDir, { recursive: true, force: true })
pnpm(['nx', 'run-many', '-t', 'build', '-p', ...APPS.map((app) => app.project)])
for (const app of APPS) {
    pnpm(
        [
            'exec',
            'vite',
            'build',
            `--base=${base}${app.name}/`,
            `--outDir=${path.join(outDir, app.name)}`,
            '--emptyOutDir',
        ],
        path.join(repoRoot, app.dir)
    )
}
writeFileSync(path.join(outDir, 'index.html'), landingPage)
writeFileSync(path.join(outDir, '404.html'), notFoundPage)
console.log(`Built GitHub Pages site for base ${base} in ${outDir}`)
