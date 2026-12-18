// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { errorCodes } from '@canton-network/core-rpc-errors'
import type { JsonRpcRequest } from '@canton-network/core-types'
import { createProxyService } from '@webext-core/proxy-service'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Browser } from 'wxt/browser'
import { fakeBrowser } from 'wxt/testing/fake-browser'

import { appPageSender, sendMessagesFrom } from '@/__tests__/message-sender.ts'
import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'
import { DAPP_RPC_KEY } from '@/shared/service-keys.ts'

import type { DappDispatcher } from './controllers/dapp/dispatch.ts'
import { registerDappService } from './dapp-service.ts'
import type { PagePresence } from './page-presence.ts'

describe('registerDappService', () => {
    const request: JsonRpcRequest = { jsonrpc: '2.0', id: 1, method: 'status' }
    const dispatcher = {
        request: vi.fn<DappDispatcher['request']>(async ({ id }) => ({
            jsonrpc: '2.0',
            id: id ?? null,
            result: null,
        })),
    }
    const connection = {
        page: 'document-1',
        origin: 'https://dapp.example',
        live: true,
    }
    const presence = {
        connection: vi.fn<PagePresence['connection']>(() => connection),
    }
    let remove: () => void

    beforeEach(() => {
        fakeBrowser.reset()
        dispatcher.request.mockClear()
        presence.connection.mockClear()
        remove = registerDappService(dispatcher, presence)
    })

    afterEach(() => {
        remove()
        vi.restoreAllMocks()
    })

    it("uses the sender's origin, not one the caller passes", async () => {
        sendMessagesFrom({
            id: fakeBrowser.runtime.id,
            origin: 'https://dapp.example',
            url: 'https://dapp.example/page',
        })
        const service = createProxyService(DAPP_RPC_KEY) as unknown as {
            request(request: JsonRpcRequest, origin: string): Promise<unknown>
        }

        await service.request(request, 'https://bank.example')

        expect(dispatcher.request).toHaveBeenCalledWith(
            request,
            'https://dapp.example',
            undefined
        )
    })

    it("passes the sender's tab and its page's connection, for the site approval prompt", async () => {
        sendMessagesFrom({
            id: fakeBrowser.runtime.id,
            origin: 'https://dapp.example',
            url: 'https://dapp.example/page',
            tab: { id: 7, windowId: 3 } as Browser.tabs.Tab,
            documentId: 'document-1',
            frameId: 0,
        })

        await createProxyService(DAPP_RPC_KEY).request(request)

        expect(dispatcher.request).toHaveBeenCalledWith(
            request,
            'https://dapp.example',
            { tabId: 7, windowId: 3, page: 'document-1', connection }
        )
        expect(presence.connection).toHaveBeenCalledWith(
            'document-1',
            'https://dapp.example'
        )
    })

    it("attributes the wallet's own pages to EXTENSION_ORIGIN, without their tab", async () => {
        sendMessagesFrom({
            ...appPageSender(),
            tab: { id: 7, windowId: 3 } as Browser.tabs.Tab,
        })

        await createProxyService(DAPP_RPC_KEY).request(request)

        expect(dispatcher.request).toHaveBeenCalledWith(
            request,
            EXTENSION_ORIGIN,
            undefined
        )
    })

    it('refuses a sender without a web origin', async () => {
        sendMessagesFrom({
            id: fakeBrowser.runtime.id,
            url: 'file:///tmp/page.html',
        })

        await expect(
            createProxyService(DAPP_RPC_KEY).request(request)
        ).rejects.toMatchObject({ code: errorCodes.provider.unauthorized })
        expect(dispatcher.request).not.toHaveBeenCalled()
    })

    it.each([
        { name: 'no request', request: undefined },
        { name: 'no jsonrpc version', request: { id: 1, method: 'status' } },
        { name: 'no method', request: { jsonrpc: '2.0', id: 1 } },
    ])('refuses $name as an invalid request', async ({ request }) => {
        sendMessagesFrom({
            id: fakeBrowser.runtime.id,
            origin: 'https://dapp.example',
            url: 'https://dapp.example/page',
        })
        const service = createProxyService(DAPP_RPC_KEY) as unknown as {
            request(request: unknown): Promise<unknown>
        }

        await expect(service.request(request)).rejects.toMatchObject({
            code: errorCodes.rpc.invalidRequest,
        })
        expect(dispatcher.request).not.toHaveBeenCalled()
    })
})
