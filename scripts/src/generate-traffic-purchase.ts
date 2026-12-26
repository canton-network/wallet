// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import * as fs from 'fs'
import * as path from 'path'

import { installDPM } from './install-dpm.ts'
import {
    cleanGeneratedDamlJsPackages,
    ensureCantonDars,
    ensureLocalnetDars,
    runDamlBuild,
    runDamlCodegen,
} from './lib/daml-codegen.ts'
import { getRepoRoot } from './lib/utils.ts'

const repoRoot = getRepoRoot()

const TRAFFIC_PURCHASE_CONFIG = {
    destDir: path.join(repoRoot, 'damljs/traffic-purchase-models'),
    packageName: 'traffic-purchase-models',
    version: '1.0.0',
}

async function main() {
    await installDPM()

    // The model data-depends on splice's published token-standard DARs; they
    // ship in the splice-node bundle that `script:fetch:localnet` downloads.
    ensureLocalnetDars()
    // ...and on the `CreditV1` interface DAR that Canton itself publishes.
    ensureCantonDars('devnet')

    const { destDir, packageName, version } = TRAFFIC_PURCHASE_CONFIG

    const darFileName = `${packageName}-${version}.dar`
    runDamlBuild(destDir)
    // CI hands damljs/ to later jobs without hidden folders such as `.daml`,
    // so the DAR is copied where the integration guide's scripts upload it from.
    fs.mkdirSync(path.join(destDir, 'dist'), { recursive: true })
    fs.copyFileSync(
        path.join(destDir, '.daml', 'dist', darFileName),
        path.join(destDir, 'dist', darFileName)
    )
    cleanGeneratedDamlJsPackages(destDir)
    runDamlCodegen({ workingDir: destDir, darFileNames: [darFileName] })
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
