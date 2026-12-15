// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { defineProgram } from '@optique/core/program'
import { createProgramParser } from '@optique/discover'
import { generateManPageAsync } from '@optique/man'

import commands from '../commands/index.ts'
import { findMan } from '../findMan.ts'
import { metadata } from '../metadata.ts'

// Mirrors runProgram(): static commands carry their own path, while
// createProgramParser() expects { path, command } entries.
const program = defineProgram({
    parser: createProgramParser(
        commands.map((command) => ({ path: command.path, command })),
        metadata
    ),
    metadata,
})

const { file, dir } = findMan()

void generateManPageAsync(program, { section: 1 }).then(async (manContents) => {
    await mkdir(dir, { recursive: true })
    await writeFile(file, manContents)
    console.log(`Generated ${path.relative(process.cwd(), file)}`)
})
