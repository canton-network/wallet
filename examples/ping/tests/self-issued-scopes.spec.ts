// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { test, expect } from '@canton-network/core-wallet-test-utils'
import type { Page } from '@playwright/test'

import {
    connectSelfIssuedWithScopes,
    createPingDappWalletGateway,
    DAPP_URL,
    expectDappConnected,
    expectDappDisconnected,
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

// Only a participant hosted party can submit directly, an external party needs interactive submission.
const submitPing = (partyId: string): LedgerApiRequest => {
    const id = `scoped-ping-${Date.now()}`
    return {
        method: 'post',
        endpoint: '/v2/commands/submit-and-wait',
        body: {
            commandId: id,
            actAs: [partyId],
            commands: [
                {
                    CreateCommand: {
                        templateId:
                            '#canton-builtin-admin-workflow-ping:Canton.Internal.Ping:Ping',
                        createArguments: {
                            id,
                            initiator: partyId,
                            responder: partyId,
                        },
                    },
                },
            ],
        },
    }
}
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

    test('submitting a ping as a participant party is rejected with ledger:read and succeeds with ledger:act', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const username = `self-issued-act-${Date.now()}`
        const authPartyHint = `auth-act-${Date.now()}`
        const participantPartyHint = `participant-act-${Date.now()}`

        await test.step('open the ping dApp', async () => {
            await dappPage.goto(DAPP_URL)
            await expect(dappPage).toHaveTitle(/Example dApp/)
        })

        await connectSelfIssuedWithScopes(wg, dappPage, {
            username,
            scopes: [],
        })
        const authPartyId = await wg.submitSelfIssuedOnboarding({
            expectedNetwork: SELF_ISSUED_NETWORK,
            partyHint: authPartyHint,
            signingProvider: 'wallet-kernel',
        })
        await expectDappConnected(dappPage, GATEWAY_NAME)
        const participantPartyId = await wg.createWalletIfNotExists({
            partyHint: participantPartyHint,
            signingProvider: 'participant',
        })

        const reconnectWithScopes = async (scopes: string[]) => {
            await test.step('log out to end the session', async () => {
                await wg.logoutFromPopup()
                await expectDappDisconnected(dappPage)
            })
            await connectSelfIssuedWithScopes(wg, dappPage, {
                username,
                scopes,
            })
            await wg.selectSelfIssuedAuthenticationParty({
                expectedNetwork: SELF_ISSUED_NETWORK,
                partyId: authPartyId,
            })
            await expectDappConnected(dappPage, GATEWAY_NAME)
        }

        await reconnectWithScopes(['ledger:read'])
        await expectLedgerApi(
            dappPage,
            submitPing(participantPartyId),
            'rejected'
        )

        await reconnectWithScopes(['ledger:act'])
        await expectLedgerApi(
            dappPage,
            submitPing(participantPartyId),
            'success'
        )
    })
})
