// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import * as path from 'path'

import { installDPM } from './install-dpm.ts'
import {
    cleanGeneratedDamlJsPackages,
    ensureCantonTrafficCreditDar,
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
    await ensureCantonTrafficCreditDar()

    const { destDir, packageName, version } = TRAFFIC_PURCHASE_CONFIG

    runDamlBuild(destDir)
    cleanGeneratedDamlJsPackages(destDir)
    runDamlCodegen({
        workingDir: destDir,
        darFileNames: [`${packageName}-${version}.dar`],
    })
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
