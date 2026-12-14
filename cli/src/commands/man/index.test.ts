// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from 'node:child_process'

import { reset } from '@logtape/logtape'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { run } from '../../__tests__/commands/run.ts'
import { findMan } from '../../findMan.ts'
import { logger } from '../../logger.ts'
import man from './index.ts'

vi.mock(import('node:child_process'), async (importOriginal) => ({
    ...(await importOriginal()),
    spawnSync: vi.fn(),
}))

describe('man', () => {
    const spawn = vi.mocked(spawnSync, { partial: true })
    const initialExitCode = process.exitCode

    async function runMan() {
        const result = await run({ commands: [man], args: ['man'] })
        expect(result.exitCode, result.stderr).toBe(0)
    }

    afterEach(async () => {
        process.exitCode = initialExitCode
        spawn.mockReset()
        vi.restoreAllMocks()
        await reset()
    })

    it('opens the packaged man page in the current terminal', async () => {
        spawn.mockReturnValueOnce({ status: 0 })

        await runMan()

        expect(spawn).toHaveBeenCalledExactlyOnceWith('man', [findMan().file], {
            stdio: 'inherit',
        })
        expect(process.exitCode).toBe(initialExitCode)
    })

    it('reports an error if the man command is not found', async () => {
        const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
        spawn.mockReturnValueOnce({
            status: null,
            error: new Error('spawnSync man ENOENT'),
        })

        await runMan()

        expect(error).toHaveBeenCalledWith(
            'Cannot run man: spawnSync man ENOENT'
        )
        expect(process.exitCode).toBe(1)
    })

    it.each([
        { status: 2, signal: null, exitCode: 2 },
        { status: null, signal: 'SIGTERM' as const, exitCode: 1 },
    ])(
        'sets exit code $exitCode for status $status and signal $signal',
        async ({ status, signal, exitCode }) => {
            spawn.mockReturnValueOnce({ status, signal })

            await runMan()

            expect(process.exitCode).toBe(exitCode)
        }
    )
})
