// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** The scopes an OAuth login asked the identity provider for */
export interface OAuthRequestedScopes {
    /** Scopes the dApp requested */
    requested: string[]
    /** The network's own space-separated scopes */
    networkScope?: string | undefined
}

const key = (stateId: string) => `oauth-scopes-${stateId}`

export function saveOAuthRequestedScopes(
    stateId: string,
    scopes: OAuthRequestedScopes
): void {
    sessionStorage.setItem(key(stateId), JSON.stringify(scopes))
}

/** Reads and forgets the scopes saved for an OAuth login. None when nothing was saved */
export function takeOAuthRequestedScopes(
    stateId: string
): OAuthRequestedScopes {
    const value = sessionStorage.getItem(key(stateId))
    sessionStorage.removeItem(key(stateId))
    return value
        ? (JSON.parse(value) as OAuthRequestedScopes)
        : { requested: [] }
}
