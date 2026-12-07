// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { WrappedCommand } from '@canton-network/core-ledger-client-types'

import type { readDarFactory } from './common.ts'

export type SpliceWrappedCommand = WrappedCommand<
    'CreateCommand' | 'ExerciseCommand'
>

export type SpliceCommandHandler = (...args: never[]) => SpliceWrappedCommand

export interface SpliceCommandTree {
    [key: string]: SpliceCommandHandler | SpliceCommandTree
}

export interface SpliceCommands {
    create: SpliceCommandTree
    exercise: SpliceCommandTree
}

export interface SpliceCodegen<
    DARType extends { packageId: string },
    Commands extends SpliceCommands = SpliceCommands,
> {
    DAR: DARType
    utils: {
        readDar: ReturnType<typeof readDarFactory>
    }
    commands: Commands
}
