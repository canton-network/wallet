// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { type SpliceMessage, WalletEvent } from '@canton-network/core-types'
import { browser } from 'wxt/browser'

import {
    NotificationRelay,
    type NotificationRelayOptions,
} from '@/shared/notification-relay.ts'
import { NOTIFICATIONS_PORT_NAME } from '@/shared/ports.ts'

/**
 * Posts each notification to the page as a JSON-RPC notification (a request
 * without `id`), which `WindowTransport.onNotification` delivers to the dApp.
 */
export function postToPage(
    window: Pick<Window, 'postMessage'>,
    target: string | undefined
): NotificationRelayOptions['deliver'] {
    return (method, params) => {
        const message: SpliceMessage = {
            type: WalletEvent.SPLICE_WALLET_REQUEST,
            request: {
                jsonrpc: '2.0',
                method,
                ...(params !== undefined && { params }),
            },
            target,
        }
        window.postMessage(message, '*')
    }
}

export function createNotificationRelay(): NotificationRelay {
    return new NotificationRelay({
        connect: () =>
            browser.runtime.connect({ name: NOTIFICATIONS_PORT_NAME }),
        deliver: postToPage(window, browser.runtime?.id),
    })
}
