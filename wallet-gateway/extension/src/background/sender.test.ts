// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest'
import type { Browser } from 'wxt/browser'

import { senderOrigin, senderTab } from './sender.ts'

describe('senderOrigin', () => {
    it.each([
        {
            sender: { origin: 'https://dapp.example', url: 'https://other/' },
            expected: 'https://dapp.example',
        },
        {
            sender: { url: 'http://localhost:2000/app?x=1#y' },
            expected: 'http://localhost:2000',
        },
        { sender: { origin: 'chrome-extension://abc' }, expected: undefined },
        { sender: { url: 'file:///tmp/page.html' }, expected: undefined },
        { sender: { origin: 'null' }, expected: undefined },
        { sender: {}, expected: undefined },
        { sender: undefined, expected: undefined },
    ])('$sender gives $expected', ({ sender, expected }) => {
        expect(senderOrigin(sender)).toBe(expected)
    })
})

describe('senderTab', () => {
    const tab = { id: 7, windowId: 3 } as Browser.tabs.Tab

    it('names the page by its documentId', () => {
        expect(
            senderTab({ tab, documentId: 'document-1', frameId: 2 })
        ).toEqual({ tabId: 7, windowId: 3, page: 'document-1' })
    })

    it('names the page by tab and frame without a documentId', () => {
        expect(senderTab({ tab, frameId: 2 })?.page).toBe(
            JSON.stringify([7, 2])
        )
        expect(senderTab({ tab, frameId: 0 })?.page).not.toBe(
            senderTab({ tab, frameId: 2 })?.page
        )
    })

    it('has none without a tab', () => {
        expect(senderTab({ documentId: 'document-1' })).toBeUndefined()
    })
})
