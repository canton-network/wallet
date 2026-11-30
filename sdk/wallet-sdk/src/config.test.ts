// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'

import { localNetGlobalSynchronizer } from './config.ts'

const synchronizer = (synchronizerAlias: string) => ({
    synchronizerAlias,
    synchronizerId: `${synchronizerAlias}::1220`,
})

describe('localNetGlobalSynchronizer', () => {
    it('picks the global synchronizer next to an app synchronizer', () => {
        expect(
            localNetGlobalSynchronizer([
                synchronizer('app-synchronizer'),
                synchronizer('global'),
            ])
        ).toBe('global::1220')
    })

    it('accepts the global-domain alias', () => {
        expect(
            localNetGlobalSynchronizer([synchronizer('global-domain')])
        ).toBe('global-domain::1220')
    })

    it('throws when there is no global synchronizer', () => {
        expect(() =>
            localNetGlobalSynchronizer([synchronizer('app-synchronizer')])
        ).toThrow('No synchronizer with alias global/global-domain')
    })
})
