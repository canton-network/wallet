// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Browser } from 'wxt/browser'

import type { SiteApprovalTab } from './site-approval.ts'

type Sender = Pick<Browser.runtime.MessageSender, 'origin' | 'url'>

/**
 * The web origin of the page a message or port comes from, as the browser
 * reports it. Firefox has no `sender.origin`, so the URL is the fallback.
 * Anything but http and https is refused, extension pages included: they
 * have the user API.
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
 * The tab and document of a message or port from a content script, if the
 * browser reports a tab. Firefox has no `documentId`, so there the document
 * is the tab and frame, which a reload keeps.
 */
export function senderTab(
    sender:
        | Pick<Browser.runtime.MessageSender, 'documentId' | 'frameId' | 'tab'>
        | undefined
): Omit<SiteApprovalTab, 'connection'> | undefined {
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
