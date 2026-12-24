// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest'

import { findMan } from './findMan.ts'

describe('findMan', () => {
    it('should return data path for wallet cli man page', () => {
        const { file, dir } = findMan()
        expect(file.includes(dir)).toBe(true)
        expect(file.endsWith('wallet.1')).toBe(true)
    })

    it('throws when the CLI package.json cannot be found', async () => {
        vi.resetModules()
        vi.doMock('node:module', () => ({
            findPackageJSON: () => undefined,
        }))

        try {
            const { findMan } = await import('./findMan.ts')
            expect(findMan).toThrow('Cannot locate the CLI package.json')
        } finally {
            vi.doUnmock('node:module')
            vi.resetModules()
        }
    })
})
