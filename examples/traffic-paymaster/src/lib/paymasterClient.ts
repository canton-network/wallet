// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { TrafficPurchaseClient } from '@canton-network/core-traffic-purchase'
import type { AccessTokenProvider } from '@canton-network/core-wallet-auth'

/**
 * `AuthTokenProvider.fromToken('')` rejects the empty token as expired.
 * `TrafficPurchaseClient` sends no `Authorization` header for an empty token.
 */
const noAuth: AccessTokenProvider = {
    getAccessToken: async () => '',
    getAuthContext: async () => ({ userId: '', accessToken: '' }),
}

/** A client for the unauthenticated API that `serve-paymaster` serves. */
export function createPaymasterClient(baseUrl: string): TrafficPurchaseClient {
    return new TrafficPurchaseClient(baseUrl, noAuth)
}

/**
 * Reads a traffic account's balance from the paymaster server. The browser's
 * wallet session lacks the rights the ledger's `/v2/traffic/accounts` requires.
 *
 * @throws if the server answers with an error or without a numeric balance.
 */
export async function fetchTrafficBalance(
    baseUrl: string,
    accountId: string
): Promise<number> {
    const url = `${baseUrl.replace(/\/$/, '')}/registry/traffic-purchase/v1/traffic/${encodeURIComponent(accountId)}`
    const response = await fetch(url)
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
        const message =
            body !== null &&
            typeof body === 'object' &&
            'error' in body &&
            typeof body.error === 'string'
                ? body.error
                : `The paymaster at ${baseUrl} answered ${response.status} for the traffic balance.`
        throw new Error(message)
    }
    if (
        body === null ||
        typeof body !== 'object' ||
        !('balance' in body) ||
        typeof body.balance !== 'number'
    ) {
        throw new Error(
            `The paymaster at ${baseUrl} returned no numeric balance for ${accountId}.`
        )
    }
    return body.balance
}
