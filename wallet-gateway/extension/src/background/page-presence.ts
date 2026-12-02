// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { browser } from 'wxt/browser'

import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { PAGE_PRESENCE_PORT_NAME } from '@/shared/ports.ts'

import { dappSenderOrigin, senderTab } from './sender.ts'

/**
 * One presence port of a dApp page, or of one of the extension's own pages,
 * from connect to disconnect.
 */
export interface PageConnection {
    /** See `RequestTab`. */
    readonly page: string
    readonly origin: string
    /**
     * False once the port disconnected or a newer connection from the same
     * tab and frame replaced it.
     */
    readonly live: boolean
}

/** The browser tab of the page that sent a dApp request. */
export interface RequestTab {
    tabId: number
    windowId: number
    /** The document that sent it: `documentId`, or the tab and frame. */
    page: string
    /**
     * The page's presence connection when the request arrived. None, or not
     * live, means the page has gone.
     */
    connection: PageConnection | undefined
}

export interface PagePresence {
    /**
     * The live connection of `page` from `origin`, if any. Take it when a
     * request arrives, before any await, so that a page that goes while the
     * request waits is noticed.
     */
    connection(page: string, origin: string): PageConnection | undefined
    /**
     * Calls `listener` once for each connection that ends: the page
     * unloaded, its content script lost the extension, or another page in
     * the same tab and frame connected.
     */
    onEnd(listener: (connection: PageConnection) => void): void
}

/**
 * Accepts the presence ports of content scripts and of the extension's own
 * pages in a tab. Must be created
 * synchronously during background start-up, as it adds a port listener.
 */
export function createPagePresence(): PagePresence {
    const listeners = new Set<(connection: PageConnection) => void>()
    // The live connection of each tab and frame. Without a `documentId`, a
    // new document there has the same `page`, so only the newest counts.
    // The wallet's own pages, which can report a dApp's tab, have frames of
    // their own, so they never replace a dApp page's connection.
    const byFrame = new Map<
        string,
        { page: string; origin: string; live: boolean }
    >()

    function end(frame: string): void {
        const connection = byFrame.get(frame)
        if (!connection) return
        byFrame.delete(frame)
        connection.live = false
        for (const listener of listeners) listener(connection)
    }

    browser.runtime.onConnect.addListener((port) => {
        if (port.name !== PAGE_PRESENCE_PORT_NAME) return
        // Only a page in a tab unloads, a dApp's or the wallet's own.
        const tab = senderTab(port.sender)
        const origin = dappSenderOrigin(port.sender)
        if (tab === undefined || origin === undefined) {
            port.disconnect()
            return
        }
        const frame = JSON.stringify([
            tab.tabId,
            port.sender?.frameId ?? 0,
            ...(origin === EXTENSION_ORIGIN ? [origin] : []),
        ])
        // The page before it may not have disconnected yet, and a request of
        // the new page must not join its prompts.
        end(frame)
        const connection = { page: tab.page, origin, live: true }
        byFrame.set(frame, connection)
        port.onDisconnect.addListener(() => {
            if (byFrame.get(frame) === connection) end(frame)
        })
    })

    return {
        connection(page, origin) {
            for (const connection of byFrame.values()) {
                if (connection.page === page && connection.origin === origin) {
                    return connection
                }
            }
            return undefined
        },
        onEnd(listener) {
            listeners.add(listener)
        },
    }
}
