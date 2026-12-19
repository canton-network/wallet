// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { RunProgramStaticOptions } from '@optique/discover'
import { captureProgramRun } from '@optique/testing/discover'

import { configureLogging } from '../../logger.ts'

export function run({
    commands,
    args,
}: {
    commands: RunProgramStaticOptions['commands']
    args: NonNullable<RunProgramStaticOptions['args']>
}) {
    return captureProgramRun({
        commands,
        metadata: { name: 'wallet' },
        args,
        colors: false,
        maxWidth: 80,
        hooks: { beforeEach: ({ value }) => configureLogging(value) },
    })
}
