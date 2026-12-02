// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'

import { createVault, VaultLockedError } from '../vault/index.ts'
import { createApprovedSiteStore, sitePrincipal } from './approved-sites.ts'

describe('sitePrincipal', () => {
    const alice = { userId: 'alice', accessToken: 'token-1' }

    it('tells equal subjects of different configured providers apart', () => {
        expect(
            sitePrincipal({ ...alice, identityProviderId: 'idp-a' })
        ).not.toBe(sitePrincipal({ ...alice, identityProviderId: 'idp-b' }))
    })
})

describe('createApprovedSiteStore', () => {
    beforeEach(() => {
        fakeBrowser.reset()
    })

    afterEach(() => {
        vi.restoreAllMocks()
    })

    async function createdVault() {
        const vault = createVault({ iterations: 1000 })
        await vault.create('abcde1')
        return vault
    }

    it('keeps approvals per principal and origin', async () => {
        const sites = createApprovedSiteStore(await createdVault())
        const alice = JSON.stringify(['idp-a', 'u1'])
        const otherAlice = JSON.stringify(['idp-b', 'u1'])

        await sites.approve(alice, 'https://a.example')
        await sites.approve(alice, 'https://b.example')
        await sites.approve('bob', 'https://a.example')
        await sites.revoke(alice, 'https://a.example')

        expect(await sites.isApproved(alice, 'https://a.example')).toBe(false)
        expect(await sites.isApproved(alice, 'https://b.example')).toBe(true)
        expect(await sites.isApproved('bob', 'https://a.example')).toBe(true)
        expect(await sites.isApproved(otherAlice, 'https://b.example')).toBe(
            false
        )
        expect(await sites.isApproved('toString', 'https://a.example')).toBe(
            false
        )
    })

    it('grants nothing from entries of another shape', async () => {
        const vault = await createdVault()
        await vault
            .defineItem<unknown>('approvedSites', { fallback: {} })
            .setValue({ u1: 'https://a.example' })
        const sites = createApprovedSiteStore(vault)

        expect(await sites.isApproved('u1', 'https://a.example')).toBe(false)
    })

    it('does not rewrite the vault to approve a site that is already approved', async () => {
        const vault = await createdVault()
        const sites = createApprovedSiteStore(vault)
        await sites.approve('alice', 'https://a.example')
        const set = vi.spyOn(fakeBrowser.storage.local, 'set')

        await sites.approve('alice', 'https://a.example')

        expect(set).not.toHaveBeenCalled()
        await sites.approve('alice', 'https://b.example')
        expect(set).toHaveBeenCalled()
    })

    it('does not rewrite the vault to revoke a site that was not approved', async () => {
        const vault = await createdVault()
        const sites = createApprovedSiteStore(vault)
        await sites.approve('alice', 'https://a.example')
        const set = vi.spyOn(fakeBrowser.storage.local, 'set')

        await sites.revoke('alice', 'https://b.example')
        await sites.revoke('bob', 'https://a.example')

        expect(set).not.toHaveBeenCalled()
        await sites.revoke('alice', 'https://a.example')
        expect(set).toHaveBeenCalled()
    })

    it("approves the wallet's own pages without a stored grant", async () => {
        const sites = createApprovedSiteStore(await createdVault())
        const set = vi.spyOn(fakeBrowser.storage.local, 'set')

        expect(await sites.isApproved('alice', EXTENSION_ORIGIN)).toBe(true)
        await sites.approve('alice', EXTENSION_ORIGIN)

        expect(set).not.toHaveBeenCalled()
    })

    it.each(['https://a.example', EXTENSION_ORIGIN])(
        'rejects %s while the vault is locked',
        async (origin) => {
            const vault = await createdVault()
            const sites = createApprovedSiteStore(vault)
            await sites.approve('alice', 'https://a.example')
            await vault.lock()

            await expect(
                sites.isApproved('alice', origin)
            ).rejects.toBeInstanceOf(VaultLockedError)
        }
    )
})
