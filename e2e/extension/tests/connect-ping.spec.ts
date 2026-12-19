// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { test } from './fixtures.ts'
import { ExtensionPage, PingPage } from './pages/index.ts'

test('creates and approves a Ping contract with the Wallet Extension', async ({
    dappPage,
    extensionId,
    extensionPage,
    serviceWorker,
}) => {
    const extension = new ExtensionPage(
        extensionPage,
        extensionId,
        serviceWorker
    )
    const ping = new PingPage(dappPage)
    const partyHint = `extension-e2e-${Date.now()}`

    await test.step('set up the vault', async () => {
        await extension.setUpVault()
    })

    await test.step('sign in to the extension with local OAuth', async () => {
        await extension.connectToLocalOAuth()
    })

    const partyId =
        await test.step('create an allocated primary wallet-kernel party', () =>
            extension.createPrimaryParty(partyHint))

    await test.step('connect Ping to the installed extension', async () => {
        await ping.expectDisconnected()
        await ping.connectToExtension(() => extension.approveSite())
    })

    await test.step('Ping lists the extension primary party', async () => {
        await ping.expectAccount(partyId)
    })

    const commandId =
        await test.step('submit a Ping contract for approval', () =>
            ping.submitPingContract())

    if (!commandId) throw new Error('no commandId found')

    await test.step('approve the Ping contract in the extension prompt', async () => {
        await extension.approvePendingPing(partyId, commandId)
        await ping.expectPingSubmitted()
    })

    await test.step('Ping reports no submission failure', async () => {
        await ping.expectNoSubmissionError()
    })

    await test.step('Ping receives the transaction lifecycle events', async () => {
        await ping.expectTxChangedEvents(commandId, [
            'pending',
            'signed',
            'executed',
        ])
    })
})
