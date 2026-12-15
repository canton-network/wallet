// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Page, Worker } from '@playwright/test'

import { expect } from '../fixtures.ts'

const PING_TEMPLATE = 'canton-builtin-admin-workflow-ping'
const DAPP_ORIGIN = 'http://localhost:8080'

// Meets the extension's password policy (6+ characters, at least 1 digit).
const VAULT_PASSWORD = 'e2e-password-1'

type ChromeActionApi = {
    chrome: {
        tabs: { query(q: { url: string }): Promise<{ id?: number }[]> }
        action: { getPopup(d: { tabId: number }): Promise<string> }
    }
}

export class ExtensionPage {
    constructor(
        private readonly page: Page,
        private readonly extensionId: string,
        private readonly serviceWorker: Worker
    ) {}

    private extensionUrl(path: string): string {
        return `chrome-extension://${this.extensionId}/${path}`
    }

    /** Creates the vault. A fresh extension redirects every page to this. */
    async setUpVault(): Promise<void> {
        await this.page.waitForURL(/#\/onboarding\/password$/)
        await expect(
            this.page.getByRole('heading', { name: 'Set a password' })
        ).toBeVisible()

        await this.page
            .getByLabel('Password', { exact: true })
            .fill(VAULT_PASSWORD)
        await this.page.getByLabel('Confirm password').fill(VAULT_PASSWORD)
        await this.page.getByRole('button', { name: 'Set password' }).click()
    }

    /** Signs in to the seeded `Local (OAuth IDP)` network. */
    async connectToLocalOAuth(): Promise<void> {
        await this.page.waitForURL(/#\/connect/)

        const network = this.page.getByLabel('Select a network')
        await expect(network).toBeEnabled()
        await network.selectOption({ label: 'Local (OAuth IDP)' })
        await this.page.getByRole('button', { name: 'Connect' }).click()

        await this.page.waitForURL(/#\/parties/, { timeout: 30_000 })
        await expect(
            this.page.getByRole('heading', { name: 'Parties' })
        ).toBeVisible()
    }

    async createPrimaryParty(partyHint: string): Promise<string> {
        await this.page.goto(this.extensionUrl('popup.html#/parties/add'))
        await expect(
            this.page.getByRole('heading', { name: 'Create a new party' })
        ).toBeVisible()

        await this.page.getByLabel('Party hint').fill(partyHint)
        await this.page
            .getByLabel('Signing provider')
            .selectOption('wallet-kernel')
        await this.page.getByLabel('Set as primary wallet').check()
        // The form's submit button reads "Add", and "Adding..." meanwhile.
        await this.page
            .getByRole('button', { name: 'Add', exact: true })
            .click()

        await this.page.waitForURL(/#\/parties/, { timeout: 60_000 })
        await expect(this.page.getByText('Party created')).toBeVisible()

        const card = this.page
            .locator('wg-wallet-card, [data-testid="wallet-card"]')
            .filter({ hasText: partyHint })
        await expect(card).toHaveCount(1)
        await expect(card.getByText('PRIMARY', { exact: true })).toBeVisible()
        await expect(card.getByText('CanActAs', { exact: true })).toBeVisible()

        // The card only shows an excerpt of the party ID, so read the full ID
        // from the wallet the card renders.
        const partyId = await card.evaluate(
            (element) =>
                (element as unknown as { wallet?: { partyId?: string } }).wallet
                    ?.partyId
        )
        if (!partyId?.startsWith(`${partyHint}::`)) {
            throw new Error(
                `Expected an allocated party ID for ${partyHint}, got ${partyId ?? 'none'}`
            )
        }
        return partyId
    }

    /**
     * The extension sets a prompt as the toolbar popup of the dApp's tab.
     * Playwright can't click the toolbar icon, so this reads the popup the
     * icon would open and loads it in a page.
     */
    private dappPopup(): Promise<string> {
        return this.serviceWorker.evaluate(async (origin) => {
            const { chrome } = globalThis as unknown as ChromeActionApi
            const [tab] = await chrome.tabs.query({ url: `${origin}/*` })
            return tab?.id === undefined
                ? ''
                : await chrome.action.getPopup({ tabId: tab.id })
        }, DAPP_ORIGIN)
    }

    private async openPrompt(route: string): Promise<Page> {
        await expect
            .poll(() => this.dappPopup(), {
                message: `the toolbar popup should show ${route}`,
                timeout: 30_000,
            })
            .toContain(`#/${route}`)

        const page = await this.page.context().newPage()
        await page.goto(await this.dappPopup())
        return page
    }

    async approveSite(): Promise<void> {
        const prompt = await this.openPrompt('approve-site')
        await expect(
            prompt.getByRole('heading', { name: 'Connect to this site?' })
        ).toBeVisible()
        await expect(prompt.getByText(DAPP_ORIGIN)).toBeVisible()
        await prompt.getByRole('button', { name: 'Approve' }).click()
    }

    async approvePendingPing(
        partyId: string,
        commandId: string
    ): Promise<void> {
        const prompt = await this.openPrompt('approve-transaction')
        await expect(
            prompt.getByRole('heading', { name: 'Approve this transaction?' })
        ).toBeVisible()
        await expect(prompt.getByText(commandId, { exact: true })).toBeVisible()
        await expect(prompt.getByText(PING_TEMPLATE)).toBeVisible()
        await expect(prompt.getByText(partyId, { exact: true })).toBeVisible()

        const approve = prompt.getByRole('button', { name: 'Approve' })
        await expect(approve).toBeEnabled()
        // The prompt closes itself once the answer is saved.
        await approve.click()
    }
}
