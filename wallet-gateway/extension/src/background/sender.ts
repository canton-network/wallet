// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Browser } from 'wxt/browser'

import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'

import type { RequestTab } from './page-presence.ts'
import { isTrustedSender } from './trusted-service.ts'

type Sender = Pick<Browser.runtime.MessageSender, 'origin' | 'url'>

/**
 * The web origin of the page a message or port comes from, as the browser
 * reports it. Firefox has no `sender.origin`, so the URL is the fallback.
 * Anything but http and https is refused, extension pages included, see
 * {@link dappSenderOrigin}.
 */
export function senderOrigin(sender: Sender | undefined): string | undefined {
    const value = sender?.origin ?? sender?.url
    if (value === undefined) return undefined
    let url: URL
    try {
        url = new URL(value)
    } catch {
        return undefined
    }
    return url.protocol === 'http:' || url.protocol === 'https:'
        ? url.origin
        : undefined
}

/**
 * The origin a dApp request or port is attributed to: the web origin of a
 * page, as {@link senderOrigin}, or {@link EXTENSION_ORIGIN} for the
 * extension's popup or app page, the pages that may also use the user API
 * (see {@link isTrustedSender}). A content script counts as its page.
 */
export function dappSenderOrigin(
    sender:
        | Pick<Browser.runtime.MessageSender, 'id' | 'origin' | 'url'>
        | undefined
): string | undefined {
    if (sender && isTrustedSender(sender)) return EXTENSION_ORIGIN
    return senderOrigin(sender)
}

/**
 * The tab and document of a message or port from a content script, if the
 * browser reports a tab. Firefox has no `documentId`, so there the document
 * is the tab and frame, which a reload keeps.
 */
export function senderTab(
    sender:
        | Pick<Browser.runtime.MessageSender, 'documentId' | 'frameId' | 'tab'>
        | undefined
): Omit<RequestTab, 'connection'> | undefined {
    const tab = sender?.tab
    if (tab?.id === undefined || tab.windowId === undefined) return undefined
    return {
        tabId: tab.id,
        windowId: tab.windowId,
        page:
            sender?.documentId ??
            JSON.stringify([tab.id, sender?.frameId ?? 0]),
    }
}
