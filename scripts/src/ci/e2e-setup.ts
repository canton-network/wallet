// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

import { Command } from '@commander-js/extra-typings'

import { DAML_RELEASE_VERSION, SUPPORTED_VERSIONS } from '../lib/utils.ts'

type Environment = {
    network: 'devnet' | 'mainnet'
    instance: 'canton' | 'localnet'
}

type Suite = {
    name: string
    project: string
    environments: Environment[]
    databases?: ('sqlite' | 'postgres')[]
    // The first browser runs in every environment and database, the others
    // only in the first combination. Browser differences rarely depend on the
    // network or store, and each extra browser doubles the suite's runtime.
    browsers?: ('chromium' | 'firefox')[]
}

const suites: Suite[] = [
    {
        name: 'ping',
        project: '@canton-network/e2e-ping',
        environments: [
            { network: 'devnet', instance: 'canton' },
            { network: 'mainnet', instance: 'canton' },
        ],
        databases: ['sqlite', 'postgres'],
        browsers: ['chromium', 'firefox'],
    },
    {
        name: 'extension',
        project: '@canton-network/e2e-extension',
        environments: [{ network: 'devnet', instance: 'canton' }],
    },
    {
        name: 'portfolio',
        project: '@canton-network/e2e-portfolio',
        environments: [
            { network: 'devnet', instance: 'localnet' },
            { network: 'mainnet', instance: 'localnet' },
        ],
    },
    {
        name: 'sdk-examples',
        project: 'docs-wallet-integration-guide-examples',
        environments: [
            { network: 'devnet', instance: 'localnet' },
            { network: 'mainnet', instance: 'localnet' },
        ],
    },
]

// The packages whose packed install the wallet-sdk-pkg job checks. Template
// files belong to the canton-dapp-* projects, not to @canton-network/create.
const sdks = [
    '@canton-network/wallet-sdk',
    '@canton-network/dapp-sdk',
    '@canton-network/dapp-sdk-react',
    '@canton-network/create',
    'canton-dapp-*',
]

function selectE2e(projects: string[]): Record<string, string> {
    const selections = suites.map((suite) => ({
        ...suite,
        environments: projects.includes(suite.project)
            ? suite.environments.map((environment) => {
                  const versions = SUPPORTED_VERSIONS[environment.network]
                  return {
                      ...environment,
                      canton_version: versions.canton.version,
                      splice_version: versions.splice.version,
                  }
              })
            : [],
    }))
    const environments = selections.flatMap((suite) => suite.environments)
    const hydration = environments.filter(
        (environment, index) =>
            environments.findIndex(
                (candidate) =>
                    candidate.network === environment.network &&
                    candidate.instance === environment.instance
            ) === index
    )

    const outputs: Record<string, string> = {
        daml_release_version: DAML_RELEASE_VERSION,
        versions: JSON.stringify(SUPPORTED_VERSIONS),
        hydrate: String(hydration.length > 0),
        'hydrate-matrix': JSON.stringify({ include: hydration }),
    }
    for (const suite of selections) {
        outputs[suite.name] = String(suite.environments.length > 0)
        const combinations = suite.environments.flatMap((environment) =>
            suite.databases
                ? suite.databases.map((db) => ({ ...environment, db }))
                : [environment]
        )
        const [browser, ...extraBrowsers] = suite.browsers ?? []
        outputs[`${suite.name}-matrix`] = JSON.stringify({
            include:
                browser === undefined
                    ? combinations
                    : [
                          ...combinations.map((combination) => ({
                              ...combination,
                              browser,
                          })),
                          ...(combinations[0] === undefined
                              ? []
                              : extraBrowsers.map((extraBrowser) => ({
                                    ...combinations[0],
                                    browser: extraBrowser,
                                }))),
                      ],
        })
    }
    return outputs
}

function showProjects(args: string[]): string[] {
    const projects: unknown = JSON.parse(
        execFileSync('pnpm', ['nx', 'show', 'projects', '--json', ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'inherit'],
        })
    )
    if (
        !Array.isArray(projects) ||
        !projects.every(
            (project): project is string => typeof project === 'string'
        )
    ) {
        throw new Error('Expected Nx to return an array of project names')
    }
    return projects
}

function main(): void {
    const program = new Command()
        .option('--base <ref>', 'Git base ref for affected selection')
        .option('--head <ref>', 'Git head ref for affected selection')
        .parse()
    const { base, head } = program.opts()
    if ((base === undefined) !== (head === undefined)) {
        program.error('--base and --head must be supplied together')
    }
    if (base === '' || head === '') {
        program.error('--base and --head must not be empty')
    }

    const e2eTargets = '--with-target=playwright:e2e,snippets'
    const allProjects = showProjects([e2eTargets])
    const mappedProjects = new Set(suites.map((suite) => suite.project))
    const unmappedProjects = allProjects.filter(
        (project) => !mappedProjects.has(project)
    )
    if (unmappedProjects.length > 0) {
        throw new Error(
            `E2E projects missing suite configuration: ${unmappedProjects.join(', ')}`
        )
    }
    // A suite whose project lost its e2e target would otherwise be skipped as unaffected.
    const missingProjects = [...mappedProjects].filter(
        (project) => !allProjects.includes(project)
    )
    if (missingProjects.length > 0) {
        throw new Error(
            `Configured e2e suites without a playwright:e2e or snippets target: ${missingProjects.join(', ')}`
        )
    }

    const affected =
        base && head ? ['--affected', `--base=${base}`, `--head=${head}`] : []
    const projects =
        base && head ? showProjects([e2eTargets, ...affected]) : allProjects
    console.log('Parsed e2e projects:', projects)
    const affectedSdks = showProjects([...affected, '--projects', ...sdks])
    console.log('Parsed SDK projects:', affectedSdks)
    const outputs = {
        ...selectE2e(projects),
        'sdk-package': String(affectedSdks.length > 0),
    }
    const content = Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join('')
    process.stdout.write(content)
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, content)
    }
}

main()
