// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { DappNotificationEvent } from '@canton-network/core-wallet-services'

/**
 * Name of the `runtime.Port` the content script, or an extension page using
 * the dApp API, opens to the background script to receive dApp notifications
 * (CIP-103 events).
 */
export const NOTIFICATIONS_PORT_NAME = 'wg-dapp-notifications'

/**
 * A notification sent from the background script over the notifications port.
 * The content script relays it to the dApp page as an id-less JSON-RPC
 * request (a JSON-RPC notification); an extension page hands it to its
 * transport's listeners.
 */
export interface NotificationPortMessage {
    method: DappNotificationEvent
    params?: unknown
}

const SITE_APPROVAL_PORT_PREFIX = 'wg-site-approval:'

/**
 * Name of the `runtime.Port` the site approval page holds open for its
 * request. The background disconnects it to make the page close.
 */
export const siteApprovalPortName = (id: string) =>
    `${SITE_APPROVAL_PORT_PREFIX}${id}`

/** The request ID of a site approval port, or undefined for another port. */
export const siteApprovalPortId = (name: string) =>
    name.startsWith(SITE_APPROVAL_PORT_PREFIX)
        ? name.slice(SITE_APPROVAL_PORT_PREFIX.length)
        : undefined

const TX_APPROVAL_PORT_PREFIX = 'wg-tx-approval:'

/**
 * Name of the `runtime.Port` the transaction approval page holds open for
 * its transaction. The background disconnects it to make the page close.
 */
export const txApprovalPortName = (transactionId: string) =>
    `${TX_APPROVAL_PORT_PREFIX}${transactionId}`

/**
 * Sent on a transaction approval port when its prompt ends without the
 * user's answer, just before the background disconnects it: the error the
 * dApp gets, so the page can tell the user why it closed.
 */
export interface TxApprovalPortMessage {
    ended: { code: number; message: string }
}

/** The transaction ID of a transaction approval port, or undefined. */
export const txApprovalPortId = (name: string) =>
    name.startsWith(TX_APPROVAL_PORT_PREFIX)
        ? name.slice(TX_APPROVAL_PORT_PREFIX.length)
        : undefined

/**
 * Name of the `runtime.Port` the content script, or an extension page using
 * the dApp API, holds open while its page is loaded. The background ends the
 * page's prompts when it disconnects.
 */
export const PAGE_PRESENCE_PORT_NAME = 'wg-page-presence'
