// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Browser } from 'wxt/browser'
import { fakeBrowser } from 'wxt/testing/fake-browser'

import { asPort, fakePort } from '@/__tests__/fake-port.ts'
import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { PAGE_PRESENCE_PORT_NAME } from '@/shared/ports.ts'

import { createPagePresence } from './page-presence.ts'

describe('createPagePresence', () => {
    const tab = { id: 7, windowId: 3 } as Browser.tabs.Tab
    let connect: (port: Browser.runtime.Port) => void

    beforeEach(() => {
        fakeBrowser.reset()
        vi.spyOn(
            fakeBrowser.runtime.onConnect,
            'addListener'
        ).mockImplementation((listener) => {
            connect = listener
        })
    })

    const connectFrom = (origin: string, url: string, documentId: string) => {
        const port = fakePort(origin, PAGE_PRESENCE_PORT_NAME)
        port.sender = {
            id: fakeBrowser.runtime.id,
            origin,
            url,
            tab,
            documentId,
            frameId: 0,
        }
        connect(asPort(port))
        return port
    }

    it("tracks the wallet's own page in a tab", () => {
        const presence = createPagePresence()

        connectFrom(EXTENSION_ORIGIN, `${EXTENSION_ORIGIN}/app.html`, 'app')

        expect(presence.connection('app', EXTENSION_ORIGIN)?.live).toBe(true)
    })

    it("keeps a dApp page's connection when a wallet page reports its tab", () => {
        const presence = createPagePresence()
        connectFrom('https://dapp.example', 'https://dapp.example/', 'dapp')
        const dapp = presence.connection('dapp', 'https://dapp.example')

        connectFrom(EXTENSION_ORIGIN, `${EXTENSION_ORIGIN}/popup.html`, 'dapp')

        expect(dapp?.live).toBe(true)
    })
})
