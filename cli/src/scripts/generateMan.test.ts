// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { mkdir, writeFile } from 'node:fs/promises'

import { generateManPageAsync } from '@optique/man'
import { describe, expect, it, vi } from 'vitest'

import { findMan } from '../findMan.ts'

vi.mock('node:fs/promises', () => {
    return {
        mkdir: vi.fn(),
        writeFile: vi.fn(),
    }
})

vi.mock('@optique/man', () => {
    return {
        generateManPageAsync: vi.fn().mockResolvedValue('test'),
    }
})

describe('generateMan', () => {
    const mocked = {
        mkdir: vi.mocked(mkdir),
        writeFile: vi.mocked(writeFile),
        generateManPageAsync: vi.mocked(generateManPageAsync),
    }
    it('should write contents of a file to a desired directory', async () => {
        const { file, dir } = findMan()
        await import('./generateMan.ts')
        expect(mocked.mkdir).toHaveBeenCalledWith(dir, { recursive: true })
        expect(mocked.writeFile).toHaveBeenCalledWith(file, 'test')
        expect(mocked.generateManPageAsync).toHaveBeenCalledOnce()
    })
})
