// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    test,
    type WalletGateway,
} from '@canton-network/core-wallet-test-utils'
import type { Page } from '@playwright/test'

import {
    setMockLoopTransactionState,
    unlinkMockLoopUser,
} from './external-signing-test-helpers.ts'
import {
    clickCreatePingContract,
    connectPingDapp,
    initializeExternalSigningParty,
    createPingDappWalletGateway,
    expectTxStatusInDappEvents,
    allocateExternalSigningParty,
    createPingContractAndApproveExternal,
} from './ping-test-helpers.ts'

test.describe('Loop external signing', () => {
    test.describe.configure({ mode: 'serial' })
    test.skip(!process.env.LOOP_API_URL, 'LOOP_API_URL is not set')

    let dappPage: Page
    let wg: WalletGateway

    test.beforeAll(async ({ browser }) => {
        const context = await browser.newContext()
        dappPage = await context.newPage()
        wg = createPingDappWalletGateway(dappPage)
        await connectPingDapp(wg, dappPage)

        const partyHint = `loop${Date.now()}`
        const { partyId, externalTxId } = await initializeExternalSigningParty({
            wg,
            partyHint,
            signingProvider: 'loop',
            linkCode: await unlinkMockLoopUser(),
        })
        await setMockLoopTransactionState(externalTxId, 'signed')
        await allocateExternalSigningParty({
            wg,
            dappPage,
            partyHint,
            partyId,
        })
    })

    test.afterAll(async () => {
        await dappPage.context().close()
    })

    test('executes a successfully signed transaction', async () => {
        const submission = await createPingContractAndApproveExternal(
            wg,
            dappPage
        )
        await setMockLoopTransactionState(submission.externalTxId, 'signed')

        await expectTxStatusInDappEvents(
            dappPage,
            submission.commandId,
            'signed'
        )
        await wg.executeSignedTransaction({ waitForClose: false })

        await expectTxStatusInDappEvents(
            dappPage,
            submission.commandId,
            'executed'
        )
        await wg.expectActivityWithStatus(submission.commandId, 'executed')
    })

    test('rejects a transaction in the wallet UI', async () => {
        const { commandId } = await wg.rejectTransaction(
            () => clickCreatePingContract(dappPage),
            { waitForClose: true }
        )

        await wg.expectActivityRemoved(commandId)
    })

    test('fails when the user rejects signing in Loop', async () => {
        const submission = await createPingContractAndApproveExternal(
            wg,
            dappPage
        )
        await setMockLoopTransactionState(submission.externalTxId, 'rejected')

        await expectTxStatusInDappEvents(
            dappPage,
            submission.commandId,
            'failed'
        )
        await wg.expectActivityWithStatus(submission.commandId, 'failed')
    })

    test('fails when Loop fails the request', async () => {
        const submission = await createPingContractAndApproveExternal(
            wg,
            dappPage
        )
        await setMockLoopTransactionState(submission.externalTxId, 'failed')

        await expectTxStatusInDappEvents(
            dappPage,
            submission.commandId,
            'failed'
        )
        await wg.expectActivityWithStatus(submission.commandId, 'failed')
    })
})
