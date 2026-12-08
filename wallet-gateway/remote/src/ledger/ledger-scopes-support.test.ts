// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { pino } from 'pino'
import { describe, expect, it, vi } from 'vitest'

import {
    getLedgerScopesSupport,
    scopesSupportOf,
} from './ledger-scopes-support.ts'

const logger = pino({ level: 'silent' })

describe('scopesSupportOf', () => {
    it.each([
        ['3.8.0', 'supported'],
        ['3.8.0-SNAPSHOT', 'supported'],
        ['3.8.1-snapshot.20261202.21477.0.v996e1bab', 'supported'],
        ['3.10.2', 'supported'],
        ['4.0.0', 'supported'],
        ['3.7.2', 'unsupported'],
        ['3.6.4', 'unsupported'],
        ['2.10.0', 'unsupported'],
        ['', 'unknown'],
        [undefined, 'unknown'],
        ['dev', 'unknown'],
    ] as const)('reports %s as %s', (version, expected) => {
        expect(scopesSupportOf(version)).toBe(expected)
    })
})

describe('getLedgerScopesSupport', () => {
    it('reports the support and the version of the ledger', async () => {
        const get = vi.fn().mockResolvedValue({ version: '3.8.0' })

        await expect(getLedgerScopesSupport({ get }, logger)).resolves.toEqual({
            scopesSupport: 'supported',
            ledgerApiVersion: '3.8.0',
        })
        expect(get).toHaveBeenCalledWith('/v2/version')
    })

    it('reports unknown when the version check fails', async () => {
        const get = vi.fn().mockRejectedValue(new Error('401 Unauthorized'))

        await expect(getLedgerScopesSupport({ get }, logger)).resolves.toEqual({
            scopesSupport: 'unknown',
        })
    })

    it('reports unknown when the version check takes too long', async () => {
        const get = vi.fn(() => new Promise<never>(() => {}))

        await expect(
            getLedgerScopesSupport({ get }, logger, 10)
        ).resolves.toEqual({ scopesSupport: 'unknown' })
    })
})
