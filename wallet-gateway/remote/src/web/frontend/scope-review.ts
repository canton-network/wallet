// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { jwtScopes } from '@canton-network/core-wallet-auth'
import {
    scopeReviewState,
    type ScopeReviewContext,
} from '@canton-network/core-wallet-ui-components/logic'

import { createUserClient } from './rpc-client.ts'

/** An issued access token waiting for the user's approval, before anything is stored or handed to the dApp */
export interface PendingScopeReview extends ScopeReviewContext {
    accessToken: string
    networkId: string
}

/**
 * Checks the issued access token's scopes against the requested ones and whether the network's ledger enforces them.
 * Undefined when the token needs no approval.
 */
export async function pendingScopeReview({
    accessToken,
    networkId,
    requested,
    networkScope = '',
}: {
    accessToken: string
    networkId: string
    /** Scopes the dApp requested */
    requested: string[]
    /** The network's own space-separated scopes */
    networkScope?: string | undefined
}): Promise<PendingScopeReview | undefined> {
    const userClient = await createUserClient(accessToken)
    const { scopesSupport } = await userClient.request({
        method: 'getLedgerScopesSupport',
        params: { networkId },
    })
    const review: PendingScopeReview = {
        accessToken,
        networkId,
        requested,
        granted: jwtScopes(accessToken),
        networkScopes: networkScope.split(/\s+/).filter(Boolean),
        scopesSupport,
    }
    return scopeReviewState(review) ? review : undefined
}
