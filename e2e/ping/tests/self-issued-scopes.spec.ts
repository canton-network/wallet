// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { test, expect } from '@canton-network/core-wallet-test-utils'
import type { Page } from '@playwright/test'

import {
    connectSelfIssuedWithScopes,
    createPingDappWalletGateway,
    DAPP_URL,
    expectDappConnected,
    expectLedgerApi,
    GATEWAY_NAME,
    type LedgerApiRequest,
    SELF_ISSUED_NETWORK,
} from './ping-test-helpers.ts'

const authenticatedUser: LedgerApiRequest = {
    method: 'get',
    endpoint: '/v2/authenticated-user',
}
const ledgerEnd: LedgerApiRequest = {
    method: 'get',
    endpoint: '/v2/state/ledger-end',
}
const packages: LedgerApiRequest = { method: 'get', endpoint: '/v2/packages' }
const party = (partyId: string): LedgerApiRequest => ({
    method: 'get',
    endpoint: '/v2/parties/{party}',
    path: { party: partyId },
})
test.describe('self-issued login with scoped access token', () => {
    // TODO: remove once CI runs Canton 3.8, earlier versions ignore the scope claim and allow every request.
    test.skip(
        !!process.env.CI,
        'scoped access tokens require Canton 3.8, which CI does not run yet'
    )

    test('a ledger:read token reads ledger data but not user or party data', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const username = `self-issued-scopes-${Date.now()}`
        const partyHint = `auth-scopes-${Date.now()}`

        await test.step('open the ping dApp', async () => {
            await dappPage.goto(DAPP_URL)
            await expect(dappPage).toHaveTitle(/Example dApp/)
        })

        await connectSelfIssuedWithScopes(wg, dappPage, {
            username,
            scopes: ['ledger:read'],
        })

        const partyId = await wg.submitSelfIssuedOnboarding({
            expectedNetwork: SELF_ISSUED_NETWORK,
            partyHint,
            signingProvider: 'wallet-kernel',
        })

        await expectDappConnected(dappPage, GATEWAY_NAME)

        await expectLedgerApi(dappPage, ledgerEnd, 'success')
        await expectLedgerApi(dappPage, packages, 'success')
        await expectLedgerApi(dappPage, authenticatedUser, 'rejected')
        await expectLedgerApi(dappPage, party(partyId), 'rejected')
    })
})
