// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { providerErrors, rpcErrors } from '@canton-network/core-rpc-errors'
import { JsonRpcRequest } from '@canton-network/core-types'
import {
    defineExtensionMessaging,
    type RemoveListenerCallback,
} from '@webext-core/messaging'

import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { DAPP_RPC_KEY } from '@/shared/service-keys.ts'

import type { DappDispatcher } from './controllers/dapp/dispatch.ts'
import type { PagePresence } from './page-presence.ts'
import { dappSenderOrigin, senderTab } from './sender.ts'

interface ProxyCall {
    path?: unknown
    args?: unknown
}

type ProxyProtocol = Record<string, (call: ProxyCall) => unknown>

/**
 * Answers `createProxyService(DAPP_RPC_KEY)` calls from content scripts and
 * the extension's own pages.
 * proxy-service's `registerService` drops the sender, so this listens on its
 * message type itself and attributes each request to the sender's origin.
 * Any origin argument the caller sends is ignored. Must be called
 * synchronously during background start-up.
 */
export function registerDappService(
    dispatcher: DappDispatcher,
    presence: Pick<PagePresence, 'connection'>
): RemoveListenerCallback {
    const messenger = defineExtensionMessaging<ProxyProtocol>()
    return messenger.onMessage(
        `proxy-service.${DAPP_RPC_KEY}`,
        async ({ sender, data }) => {
            const origin = dappSenderOrigin(sender)
            if (origin === undefined) {
                throw providerErrors.unauthorized({
                    message:
                        'dApp requests must come from an http(s) page or the wallet itself',
                })
            }
            const path = data?.path
            if (
                !Array.isArray(path) ||
                path.length !== 1 ||
                path[0] !== 'request'
            ) {
                throw new Error('Unknown method')
            }
            const [arg] = Array.isArray(data.args) ? data.args : []
            const parsed = JsonRpcRequest.safeParse(arg)
            if (!parsed.success) {
                throw rpcErrors.invalidRequest({
                    message: 'Invalid dApp request',
                })
            }
            // The wallet's own pages are signed for without a prompt, so
            // nothing about their tab matters.
            const page =
                origin === EXTENSION_ORIGIN ? undefined : senderTab(sender)
            return await dispatcher.request(
                parsed.data,
                origin,
                page && {
                    ...page,
                    // Taken before any await, so a prompt can tell whether
                    // the page went while the request waited.
                    connection: presence.connection(page.page, origin),
                }
            )
        }
    )
}
