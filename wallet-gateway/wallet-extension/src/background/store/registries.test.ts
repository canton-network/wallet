// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

import { createVault, VaultLockedError } from '../vault/index.ts'
import { createRegistryStore } from './registries.ts'

describe('createRegistryStore', () => {
    beforeEach(() => {
        fakeBrowser.reset()
    })

    it('starts with the LocalNet scan registry', async () => {
        const vault = createVault({ iterations: 1000 })
        await vault.create('abcde1')
        const registries = createRegistryStore(vault)

        await expect(registries.forNetwork('canton:localnet')).resolves.toEqual(
            ['http://scan.localhost:4000']
        )
        await expect(
            registries.forNetwork('canton:local-oauth')
        ).resolves.toEqual([])
    })

    it('restores the defaults and keeps the added registries', async () => {
        const vault = createVault({ iterations: 1000 })
        await vault.create('abcde1')
        const registries = createRegistryStore(vault)

        await registries.add('canton:localnet', 'https://scan.example.com/')
        await registries.remove('canton:localnet', 'http://scan.localhost:4000')
        await registries.restoreDefaults('canton:localnet')

        await expect(registries.forNetwork('canton:localnet')).resolves.toEqual(
            ['https://scan.example.com', 'http://scan.localhost:4000']
        )
    })

    it('keeps both of two concurrent adds', async () => {
        const vault = createVault({ iterations: 1000 })
        await vault.create('abcde1')
        const registries = createRegistryStore(vault)

        await Promise.all([
            registries.add('canton:devnet', 'https://a.example'),
            registries.add('canton:devnet', 'https://b.example'),
        ])

        await expect(registries.forNetwork('canton:devnet')).resolves.toEqual([
            'https://a.example',
            'https://b.example',
        ])
    })

    it('rejects while the vault is locked', async () => {
        const vault = createVault({ iterations: 1000 })
        await vault.ready
        const registries = createRegistryStore(vault)

        await expect(
            registries.forNetwork('canton:localnet')
        ).rejects.toBeInstanceOf(VaultLockedError)
    })
})
