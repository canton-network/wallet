// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Installs DPM and fetches the localnet and Canton DARs if they are missing, so DAML codegen tasks can run in parallel.
 */

import { installDPM } from './install-dpm.ts'
import { ensureCantonDars, ensureLocalnetDars } from './lib/daml-codegen.ts'

async function main() {
    await installDPM()
    ensureLocalnetDars()
    ensureCantonDars('devnet')
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
