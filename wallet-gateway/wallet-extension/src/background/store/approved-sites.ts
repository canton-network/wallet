// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'

import type { SignedInContext } from '../auth-context.ts'
import type { Vault } from '../vault/index.ts'

/** Approved site origins by principal, see `sitePrincipal`. */
type ApprovedSites = Record<string, string[]>

/**
 * Who site approvals belong to: the configured identity provider the user
 * signed in through, plus the user's subject. The provider is the one the
 * extension recorded at sign-in, not the token's issuer claim, which any
 * configured provider could set, nor the session's network, which can be
 * changed after sign-in.
 */
export function sitePrincipal(context: SignedInContext): string {
    return JSON.stringify([context.identityProviderId, context.userId])
}

/**
 * The sites each principal allowed to use the dApp API, plus the wallet's own
 * pages ({@link EXTENSION_ORIGIN}), which count as approved without a stored
 * grant. Not per network: an approval holds on every network of the same
 * identity provider. Every method throws `VaultLockedError` while the vault
 * is locked.
 */
export interface ApprovedSiteStore {
    isApproved(principal: string, origin: string): Promise<boolean>
    approve(principal: string, origin: string): Promise<void>
    revoke(principal: string, origin: string): Promise<void>
}

/**
 * Keeps the approved sites in the vault item `approvedSites`.
 */
export function createApprovedSiteStore(
    vault: Pick<Vault, 'defineItem'>
): ApprovedSiteStore {
    const item = vault.defineItem<ApprovedSites>('approvedSites', {
        fallback: {},
    })
    const originsOf = (sites: ApprovedSites, principal: string): string[] => {
        const origins = Object.hasOwn(sites, principal)
            ? sites[principal]
            : undefined
        return Array.isArray(origins) ? origins : []
    }
    // Every write re-encrypts the vault, so approve and revoke skip one that
    // changes nothing.
    const store: ApprovedSiteStore = {
        async isApproved(principal, origin) {
            const sites = await item.getValue()
            return (
                origin === EXTENSION_ORIGIN ||
                originsOf(sites, principal).includes(origin)
            )
        },
        async approve(principal, origin) {
            if (await store.isApproved(principal, origin)) return
            await item.update((sites) => {
                const origins = originsOf(sites, principal)
                return origins.includes(origin)
                    ? sites
                    : { ...sites, [principal]: [...origins, origin] }
            })
        },
        async revoke(principal, origin) {
            if (!(await store.isApproved(principal, origin))) return
            await item.update((sites) => ({
                ...sites,
                [principal]: originsOf(sites, principal).filter(
                    (site) => site !== origin
                ),
            }))
        },
    }
    return store
}
