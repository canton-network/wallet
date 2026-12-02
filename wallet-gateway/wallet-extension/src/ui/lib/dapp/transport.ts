// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    CallbackTransport,
    type NotificationHandler,
} from '@canton-network/core-rpc-transport'
import { createProxyService } from '@webext-core/proxy-service'
import { browser, type Browser } from 'wxt/browser'

import type { DappService } from '@/background/controllers/dapp/dispatch.ts'
import { NotificationRelay } from '@/shared/notification-relay.ts'
import {
    createPagePresence,
    type PagePresence,
} from '@/shared/page-presence.ts'
import { NOTIFICATIONS_PORT_NAME } from '@/shared/ports.ts'
import { DAPP_RPC_KEY } from '@/shared/service-keys.ts'

export interface ExtensionLocalTransportOptions {
    /** The background's dApp API. */
    dispatcher: DappService
    /** Opens a notifications port to the background. */
    connectNotifications: () => Browser.runtime.Port
    /** Opened before each request, as `connect` or a transaction may prompt. */
    presence: PagePresence
}

/**
 * Sends dApp API requests from one of the extension's own pages straight to
 * the background, which answers them as from `EXTENSION_ORIGIN`. It takes
 * the place of `WindowTransport` and the content script there. Like the
 * content script, it (re)opens the notifications port after a connected
 * `connect` or `status`.
 */
export function createExtensionLocalTransport({
    dispatcher = createProxyService<DappService>(DAPP_RPC_KEY),
    connectNotifications = () =>
        browser.runtime.connect({ name: NOTIFICATIONS_PORT_NAME }),
    presence = createPagePresence(),
}: Partial<ExtensionLocalTransportOptions> = {}): CallbackTransport {
    const handlers = new Set<NotificationHandler>()
    const relay = new NotificationRelay({
        connect: connectNotifications,
        deliver: (method, params) =>
            handlers.forEach((handler) => handler(method, params)),
    })
    return new CallbackTransport({
        request: async (request) => {
            presence.open()
            const response = await dispatcher.request(request)
            if ('result' in response) {
                relay.onResponse(request.method, response.result)
            }
            return response
        },
        subscribe: (handler) => {
            handlers.add(handler)
            return () => {
                handlers.delete(handler)
            }
        },
    })
}
