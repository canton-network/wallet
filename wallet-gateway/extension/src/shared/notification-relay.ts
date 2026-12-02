// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { JsonRpcRequest } from '@canton-network/core-types'
import type { Browser } from 'wxt/browser'

import { logger } from '@/shared/logger.ts'
import type { NotificationPortMessage } from '@/shared/ports.ts'

type Port = Browser.runtime.Port

/** The params of a JSON-RPC notification. */
export type NotificationParams = NonNullable<JsonRpcRequest['params']>

export interface NotificationRelayOptions {
    /** Opens a notifications port to the background script. */
    connect: () => Port
    /** Hands a notification to the dApp. */
    deliver: (method: string, params: NotificationParams | undefined) => void
}

const isJsonRpcParams = (params: unknown): params is NotificationParams =>
    typeof params === 'object' && params !== null

/**
 * Whether a dApp JSON-RPC response reports an authenticated connection, i.e.
 * the dApp is now entitled to receive notifications.
 */
export function isConnectedResponse(method: string, result: unknown): boolean {
    if (typeof result !== 'object' || result === null) return false
    switch (method) {
        case 'connect':
            return (result as { isConnected?: unknown }).isConnected === true
        case 'status':
            return (
                (result as { connection?: { isConnected?: unknown } })
                    .connection?.isConnected === true
            )
        default:
            return false
    }
}

/**
 * Relays notifications from the background script to a dApp: a page's, for
 * the content script, or one running in an extension page.
 *
 * A notifications port is opened once the dApp is connected, and each port
 * message is delivered as a notification. The background closes the port
 * when there is no session, on logout, when the site isn't approved or
 * disconnects, and when the vault locks; it is reopened on the next
 * connected `connect` / `status` response.
 */
export class NotificationRelay {
    private port: Port | undefined

    constructor(private readonly options: NotificationRelayOptions) {}

    get isOpen(): boolean {
        return this.port !== undefined
    }

    /** Inspect a JSON-RPC response relayed to the dApp. */
    onResponse(method: string, result: unknown): void {
        if (isConnectedResponse(method, result)) {
            this.open()
        }
    }

    open(): void {
        if (this.port) return

        let port: Port
        try {
            port = this.options.connect()
        } catch (error) {
            // e.g. the extension was reloaded and this context is orphaned
            logger.warn('Unable to open the notifications port: {*}', {
                error,
            })
            return
        }

        this.port = port
        port.onMessage.addListener((message: NotificationPortMessage) =>
            this.relay(message)
        )
        port.onDisconnect.addListener(() => {
            if (this.port === port) {
                this.port = undefined
            }
        })
    }

    close(): void {
        const port = this.port
        this.port = undefined
        port?.disconnect()
    }

    private relay({ method, params }: NotificationPortMessage): void {
        if (params !== undefined && !isJsonRpcParams(params)) {
            logger.warn('Dropping notification with invalid params: {*}', {
                method,
            })
            return
        }

        this.options.deliver(method, params)
    }
}
