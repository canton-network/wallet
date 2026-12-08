// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    test,
    expect,
    type ScopeReviewCheck,
    type WalletGateway,
} from '@canton-network/core-wallet-test-utils'
import type { Locator, Page } from '@playwright/test'

import {
    connectSelfIssuedWithScopes,
    createPingDappWalletGateway,
    DAPP_URL,
    expectDappConnected,
    expectDappDisconnected,
    expectLedgerApi,
    fillDappScopes,
    GATEWAY_NAME,
    type LedgerApiRequest,
    SELF_ISSUED_NETWORK,
} from './ping-test-helpers.ts'

const DAPP_ORIGIN = new URL(DAPP_URL).origin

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

async function openPingDapp(dappPage: Page): Promise<void> {
    await test.step('open the ping dApp', async () => {
        await dappPage.goto(DAPP_URL)
        await expect(dappPage).toHaveTitle(/Example dApp/)
    })
}

// Opens the gateway's login form with the given scopes requested by the dApp
async function openLoginFormWithScopes(
    wg: WalletGateway,
    dappPage: Page,
    scopes: string[]
): Promise<Page> {
    await openPingDapp(dappPage)
    await fillDappScopes(dappPage, scopes)
    return test.step('open the login form', async () => wg.openLoginForm())
}

async function expectReviewedScope(
    review: Locator,
    scope: string,
    status: 'Granted' | 'Added' | 'Missing' | 'Not enforced'
): Promise<void> {
    await expect(
        review
            .locator('wg-scope-list li')
            .filter({ has: review.page().getByText(scope, { exact: true }) }),
        `the review should list ${scope} as ${status}`
    ).toContainText(status)
}

// The token got exactly the requested scopes
const expectReviewAsRequested =
    (scopes: string[]): ScopeReviewCheck =>
    async (review) => {
        await expect(review).toContainText(
            `${DAPP_ORIGIN} will get the access scopes it requested`
        )
        for (const scope of scopes) {
            await expectReviewedScope(review, scope, 'Granted')
        }
    }

const expectReviewUnrestricted: ScopeReviewCheck = async (review) => {
    await expect(review).toContainText(
        `${DAPP_ORIGIN} will get full ledger access`
    )
    await expect(review).toContainText(
        "It didn't request any ledger access scopes."
    )
}

// Onboards a new self-issued user with a wallet-kernel authentication party, connecting with the given scopes
async function onboardWithScopes(
    wg: WalletGateway,
    dappPage: Page,
    scopes: string[]
): Promise<{ username: string; partyId: string }> {
    const username = `self-issued-scopes-${Date.now()}`
    await openPingDapp(dappPage)
    await connectSelfIssuedWithScopes(wg, dappPage, { username, scopes })
    const partyId = await wg.submitSelfIssuedOnboarding({
        expectedNetwork: SELF_ISSUED_NETWORK,
        partyHint: `auth-scopes-${Date.now()}`,
        signingProvider: 'wallet-kernel',
        checkScopeReview:
            scopes.length > 0
                ? expectReviewAsRequested(scopes)
                : expectReviewUnrestricted,
    })
    await expectDappConnected(dappPage, GATEWAY_NAME)
    return { username, partyId }
}

// Submits the open login form for the self-issued network
async function submitSelfIssuedLoginForm(popup: Page): Promise<void> {
    await test.step('submit the login form', async () => {
        await popup
            .getByLabel('Select a network')
            .selectOption({ label: SELF_ISSUED_NETWORK })
        await popup
            .getByLabel('Username')
            .fill(`self-issued-scopes-${Date.now()}`)
        await popup
            .locator('wg-login-form')
            .getByRole('button', { name: 'Connect' })
            .click()
        await expect(popup).toHaveURL(/\/self-issued-login\/?/)
    })
}

test.describe('self-issued login with scoped access token', () => {
    // TODO: remove once CI runs Canton 3.8, earlier versions ignore the scope claim and allow every request.
    test.skip(
        !!process.env.CI,
        'scoped access tokens require Canton 3.8, which CI does not run yet'
    )

    test('an unscoped token reads ledger, user and party data', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const { partyId } = await onboardWithScopes(wg, dappPage, [])

        await expectLedgerApi(dappPage, ledgerEnd, 'success')
        await expectLedgerApi(dappPage, packages, 'success')
        await expectLedgerApi(dappPage, authenticatedUser, 'success')
        await expectLedgerApi(dappPage, party(partyId), 'success')
    })

    test('a ledger:read token reads ledger data but not user or party data', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const { partyId } = await onboardWithScopes(wg, dappPage, [
            'ledger:read',
        ])

        await expectLedgerApi(dappPage, ledgerEnd, 'success')
        await expectLedgerApi(dappPage, packages, 'success')
        await expectLedgerApi(dappPage, authenticatedUser, 'rejected')
        await expectLedgerApi(dappPage, party(partyId), 'rejected')
    })

    test('a users:self token reads its own user but not ledger or party data', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const { partyId } = await onboardWithScopes(wg, dappPage, [
            'users:self',
        ])

        await expectLedgerApi(dappPage, authenticatedUser, 'success')
        await expectLedgerApi(dappPage, ledgerEnd, 'rejected')
        await expectLedgerApi(dappPage, packages, 'rejected')
        await expectLedgerApi(dappPage, party(partyId), 'rejected')
    })

    test('submitting a ping as a participant party is rejected with ledger:read and succeeds with ledger:act', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const { username, partyId: authPartyId } = await onboardWithScopes(
            wg,
            dappPage,
            []
        )
        const participantPartyId = await wg.createWalletIfNotExists({
            partyHint: `participant-act-${Date.now()}`,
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
                checkScopeReview: expectReviewAsRequested(scopes),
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

    test('the login form and the review list unrecognized scopes apart, and cancelling the review leaves the dApp disconnected', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const popup = await openLoginFormWithScopes(wg, dappPage, [
            'ledger:read',
            'made:up',
        ])

        await test.step('the login form lists recognized and unrecognized scopes apart', async () => {
            const requested = popup.locator('wg-requested-scopes')
            await expect(
                requested.locator('.alert-info .scope'),
                'ledger:read should be listed as recognized'
            ).toHaveText(['ledger:read'])
            await expect(
                requested.locator('.alert-warning'),
                'the login form should warn about unrecognized scopes'
            ).toContainText("Wallet Gateway doesn't recognize these scopes.")
            await expect(
                requested.locator('.alert-warning .scope'),
                'made:up should be listed as not recognized'
            ).toHaveText(['made:up'])
        })

        await submitSelfIssuedLoginForm(popup)
        await wg.startSelfIssuedOnboarding({
            partyHint: `auth-scopes-${Date.now()}`,
            signingProvider: 'wallet-kernel',
        })

        const review = await wg.scopeReview()
        await test.step('the review lists the unrecognized scope apart', async () => {
            await expectReviewAsRequested(['ledger:read'])(review)
            await expect(
                review.getByRole('heading', { name: 'Unrecognized scopes' }),
                'the review should list unrecognized scopes under their own heading'
            ).toBeVisible()
            await expectReviewedScope(review, 'made:up', 'Granted')
        })

        await test.step('cancelling the review returns to the login form', async () => {
            await review.getByRole('button', { name: 'Cancel' }).click()
            await expect(popup).toHaveURL(/\/login\//)
            await expect(
                popup.locator('wg-login-form'),
                'the login form should be shown again'
            ).toBeVisible()
            await expectDappDisconnected(dappPage)
        })
    })

    test('the login form warns that only unrecognized scopes may give full access', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)
        const popup = await openLoginFormWithScopes(wg, dappPage, ['made:up'])

        await test.step('the login form lists the unrecognized scope and warns about full access', async () => {
            const requested = popup.locator('wg-requested-scopes')
            await expect(
                requested.locator('.alert-danger'),
                'the login form should say no requested scope is recognized'
            ).toContainText(
                `${DAPP_ORIGIN} requests ledger access scopes Wallet Gateway doesn't recognize`
            )
            await expect(
                requested.locator('.alert-danger .scope'),
                'made:up should be listed as not recognized'
            ).toHaveText(['made:up'])
            await expect(
                requested,
                'the login form should warn that the dApp may get full access'
            ).toContainText(
                "If the ledger doesn't recognize them either, the dApp gets full ledger access."
            )
        })

        await submitSelfIssuedLoginForm(popup)
    })
})
