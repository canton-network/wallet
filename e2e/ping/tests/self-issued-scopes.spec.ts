// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    test,
    expect,
    type WalletGateway,
} from '@canton-network/core-wallet-test-utils'
import type { Page } from '@playwright/test'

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
    })
    await expectDappConnected(dappPage, GATEWAY_NAME)
    return { username, partyId }
}

// Fills the open login form for the self-issued network and checks that it only submits once the consent is ticked
async function submitLoginFormWithConsent(
    popup: Page,
    consentLabel: string
): Promise<void> {
    await popup
        .getByLabel('Select a network')
        .selectOption({ label: SELF_ISSUED_NETWORK })
    await popup.getByLabel('Username').fill(`self-issued-scopes-${Date.now()}`)
    const consentCheckbox = popup.getByRole('checkbox', { name: consentLabel })
    const connectButton = popup.getByRole('button', { name: 'Connect' })

    await test.step('connecting without consent is blocked', async () => {
        await expect(consentCheckbox).not.toBeChecked()
        await connectButton.click()
        expect(
            await consentCheckbox.evaluate(
                (el) => (el as HTMLInputElement).validity.valueMissing
            ),
            'the unticked consent should keep the form from submitting'
        ).toBe(true)
        await expect(
            popup,
            'the login form should stay open without consent'
        ).toHaveURL(/\/login\//)
        await expect(connectButton).toBeVisible()
    })

    await test.step('connecting with consent opens the self-issued login', async () => {
        await consentCheckbox.check()
        await connectButton.click()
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

        await openPingDapp(dappPage)
        await fillDappScopes(dappPage, [])
        const popup = await test.step('open the login form', async () =>
            wg.openLoginForm())
        await expect(
            popup.locator('wg-scope-consent'),
            'the consent should warn that the dApp gets full access'
        ).toContainText(
            `${DAPP_ORIGIN} requested no specific permissions and will have full ledger access`
        )
        await submitLoginFormWithConsent(popup, 'I allow this dApp full access')
        const partyId = await wg.submitSelfIssuedOnboarding({
            expectedNetwork: SELF_ISSUED_NETWORK,
            partyHint: `auth-scopes-${Date.now()}`,
            signingProvider: 'wallet-kernel',
        })
        await expectDappConnected(dappPage, GATEWAY_NAME)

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

    test('the login form lists unrecognized scopes and needs consent to connect', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)

        await openPingDapp(dappPage)
        await fillDappScopes(dappPage, ['ledger:read', 'made:up'])
        const popup = await test.step('open the login form', async () =>
            wg.openLoginForm())

        await test.step('the consent separates recognized and unrecognized scopes apart', async () => {
            const consent = popup.locator('wg-scope-consent')
            await expect(
                consent,
                'the consent should warn about unrecognized scopes'
            ).toContainText(
                `${DAPP_ORIGIN} requests limited access, but Wallet Gateway doesn't recognize some of the permissions`
            )
            await expect(
                consent.locator('.alert-success .scope'),
                'ledger:read should be listed as recognized'
            ).toHaveText(['ledger:read'])
            await expect(
                consent.locator('.alert-warning .scope'),
                'made:up should be listed as not recognized'
            ).toHaveText(['made:up'])
        })

        await submitLoginFormWithConsent(
            popup,
            'I allow this dApp to use these permissions'
        )
    })

    test('the login form warns that only unrecognized scopes may give full access and needs consent to connect', async ({
        page: dappPage,
    }: {
        page: Page
    }) => {
        const wg = createPingDappWalletGateway(dappPage)

        await openPingDapp(dappPage)
        await fillDappScopes(dappPage, ['made:up'])
        const popup = await test.step('open the login form', async () =>
            wg.openLoginForm())

        await test.step('the consent lists the unrecognized scope and warns about full access', async () => {
            const consent = popup.locator('wg-scope-consent')
            await expect(
                consent,
                'the consent should say no requested scope is recognized'
            ).toContainText(
                `${DAPP_ORIGIN} requests permissions Wallet Gateway doesn't recognize`
            )
            await expect(
                consent.locator('.alert-danger .scope'),
                'made:up should be listed as not recognized'
            ).toHaveText(['made:up'])
            await expect(
                consent,
                'the consent should warn that the dApp may get full access'
            ).toContainText(
                "If the ledger doesn't recognize them either, the dApp gets full access."
            )
        })

        await submitLoginFormWithConsent(
            popup,
            'I understand this dApp may get full access'
        )
    })
})
