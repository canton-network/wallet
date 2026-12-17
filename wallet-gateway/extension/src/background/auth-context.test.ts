// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

import { jwt } from '@/__tests__/jwt.ts'

import { createAuthContextStore } from './auth-context.ts'
import { createVault, type Vault, VaultLockedError } from './vault/index.ts'

const PASSWORD = 'first password 1'
// The store only reads the subject.
const TOKEN = jwt({ sub: 'alice' })
const CONTEXT = {
    userId: 'alice',
    accessToken: TOKEN,
    identityProviderId: 'idp-1',
}

async function createdVault(): Promise<Vault> {
    const vault = createVault({ iterations: 1000 })
    await vault.ready
    await vault.create(PASSWORD)
    return vault
}

describe('createAuthContextStore', () => {
    beforeEach(() => {
        fakeBrowser.reset()
    })

    it('keeps the context through a lock and loses it on reset', async () => {
        const vault = await createdVault()
        const authContext = createAuthContextStore(vault)
        await authContext.store(TOKEN, 'idp-1')

        await vault.lock()
        await expect(authContext.load()).rejects.toThrow(VaultLockedError)

        await vault.unlock(PASSWORD)
        expect(await authContext.load()).toEqual(CONTEXT)

        await vault.reset()
        await vault.create(PASSWORD)
        expect(await authContext.load()).toBeUndefined()
    })

    it('treats a context stored without its provider as signed out', async () => {
        const vault = await createdVault()
        await vault
            .defineItem<object | null>('authContext', { fallback: null })
            .setValue({ userId: 'alice', accessToken: TOKEN })

        expect(await createAuthContextStore(vault).load()).toBeUndefined()
    })

    it('never writes the token to storage in plaintext', async () => {
        const authContext = createAuthContextStore(await createdVault())

        await authContext.store(TOKEN, 'idp-1')

        const stored = JSON.stringify([
            await fakeBrowser.storage.local.get(),
            await fakeBrowser.storage.session.get(),
        ])
        expect(stored).not.toContain(TOKEN)
        expect(stored).not.toContain('authContext')
    })
})
