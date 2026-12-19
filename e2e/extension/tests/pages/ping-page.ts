// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { openWalletPicker } from '@canton-network/core-wallet-test-utils'
import type { Page } from '@playwright/test'

import { expect } from '../fixtures.ts'

const CONNECTED_GATEWAY_ID_PATTERN = /^browser:ext:canton-wallet$/

export class PingPage {
    constructor(private readonly page: Page) {}

    async expectDisconnected(): Promise<void> {
        await expect(this.page).toHaveTitle(/Example dApp/)
        await expect(
            this.page.getByTestId('connection-indicator-disconnected')
        ).toBeVisible()
        await expect(this.page.getByTestId('connect-wallet')).toBeVisible()
    }

    /**
     * Picks the extension in the wallet picker. The dApp's `connect` waits
     * for the user to approve the site, so `approve` runs in the meantime.
     */
    async connectToExtension(approve: () => Promise<void>): Promise<void> {
        const picker = await openWalletPicker(
            this.page,
            this.page.getByTestId('connect-wallet')
        )
        const wallet = picker.getByRole('button', {
            name: 'Connect to Wallet Extension',
        })
        await expect(wallet).toBeVisible()
        await expect(picker.getByLabel('Install Wallet Extension')).toHaveCount(
            0
        )

        // Extension wallets connect on selection; the picker then closes itself.
        await wallet.click()
        await approve()

        await expect(async () => {
            expect(await this.page.getByTestId('connect-wallet').count()).toBe(
                0
            )
            expect(await this.page.getByTestId('open-wallet').isEnabled()).toBe(
                true
            )
            expect(
                await this.page
                    .getByTestId('connection-indicator-connected')
                    .isVisible()
            ).toBe(true)
            expect(
                await this.page.getByTestId('connected-gateway').textContent()
            ).toMatch(CONNECTED_GATEWAY_ID_PATTERN)
            expect(await this.page.locator('p.error').count()).toBe(0)
        }).toPass({ timeout: 15_000 })
    }

    async expectAccount(partyId: string): Promise<void> {
        await this.page.getByRole('button', { name: 'Accounts' }).click()

        const requestedAccount = this.page
            .getByText(partyId)
            .filter({ visible: true })

        if ((await requestedAccount.count()) > 0) {
            await expect(requestedAccount.first()).toBeVisible()
        }

        await expect(async () => {
            const primaryCount = await this.page
                .locator('li')
                .filter({ hasText: '(primary)' })
                .filter({ visible: true })
                .count()
            expect(primaryCount).toBeGreaterThan(0)
        }).toPass({ timeout: 15_000 })
    }

    /**
     * Submits a Ping contract. The dApp's request waits for the user to
     * approve the transaction, so the button stays disabled until then.
     * Resolves to the command ID of the pending transaction.
     */
    async submitPingContract(): Promise<string> {
        await this.page
            .getByRole('button', { name: 'Ledger Submission' })
            .click()
        const createButton = this.page.getByRole('button', {
            name: 'create Ping contract',
            exact: true,
        })
        await expect(createButton).toBeEnabled()
        await createButton.click()

        // Each event renders as its JSON and then the parsed transaction, and
        // only the event carries a command ID.
        const events = this.txChangedEvents().filter({
            hasText: '"commandId"',
        })
        await expect(events.first()).toBeVisible({ timeout: 30_000 })
        const { commandId } = JSON.parse(
            (await events.first().textContent()) ?? '{}'
        ) as { commandId?: string }
        if (!commandId) {
            throw new Error('No txChanged event carried a command ID')
        }
        return commandId
    }

    async expectPingSubmitted(): Promise<void> {
        await this.page
            .getByRole('button', { name: 'Ledger Submission' })
            .click()
        await expect(
            this.page.getByRole('button', {
                name: 'create Ping contract',
                exact: true,
            })
        ).toBeEnabled({ timeout: 60_000 })
    }

    // Each received event is rendered as pretty-printed JSON, newest first.
    private txChangedEvents() {
        return this.page.locator('.terminal-display pre > p')
    }

    /**
     * Expect the Ledger Submission panel to list the statuses of the
     * `txChanged` events received for a command, oldest first.
     */
    async expectTxChangedEvents(
        commandId: string,
        statuses: string[]
    ): Promise<void> {
        await this.page
            .getByRole('button', { name: 'Ledger Submission' })
            .click()
        const events = this.txChangedEvents().filter({
            hasText: `"commandId": "${commandId}"`,
        })

        await expect(async () => {
            const observed = (await events.allTextContents())
                .map((text) => (JSON.parse(text) as { status: string }).status)
                .toReversed()
            expect(observed).toEqual(statuses)
        }).toPass({ timeout: 60_000 })
    }

    async expectNoSubmissionError(): Promise<void> {
        await expect(this.page.locator('p.error')).toHaveCount(0)
    }
}
