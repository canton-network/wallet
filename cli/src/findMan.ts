// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { findPackageJSON } from 'node:module'
import path from 'node:path'

import packageJson from '../package.json' with { type: 'json' }

export const findMan = () => {
    const packageJsonPath = findPackageJSON(import.meta.url)
    if (!packageJsonPath) throw new Error('Cannot locate the CLI package.json')

    const file = path.join(path.dirname(packageJsonPath), packageJson.man[0])
    const dir = path.dirname(file)

    return {
        file,
        dir,
    }
}
