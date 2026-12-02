// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

import { asPort, type FakePort, fakePort } from '@/__tests__/fake-port.ts'
import type { DappService } from '@/background/controllers/dapp/dispatch.ts'
import { EXTENSION_ORIGIN } from '@/shared/auth-protocol.ts'

import { createExtensionLocalTransport } from './transport.ts'

describe('createExtensionLocalTransport', () => {
    let request: Mock<DappService['request']>
    let open: Mock<() => void>
    let ports: FakePort[]
    let transport: ReturnType<typeof createExtensionLocalTransport>

    const answer = (result: unknown) =>
        request.mockImplementationOnce(async ({ id }) => ({
            jsonrpc: '2.0',
            id: id ?? null,
            result,
        }))

    beforeEach(() => {
        request = vi.fn()
        open = vi.fn()
        ports = []
        transport = createExtensionLocalTransport({
            dispatcher: { request },
            connectNotifications: () => {
                const port = fakePort(EXTENSION_ORIGIN)
                ports.push(port)
                return asPort(port)
            },
            presence: { open },
        })
    })

    it('holds the page presence before a request, as it may prompt', async () => {
        answer(null)

        await transport.submit({ method: 'connect' })

        expect(open).toHaveBeenCalledBefore(request)
    })

    it('delivers notifications once connected', async () => {
        const handler = vi.fn()
        transport.onNotification!(handler)
        answer({ isConnected: false })
        await transport.submit({ method: 'connect' })
        expect(ports).toHaveLength(0)

        answer({ isConnected: true })
        await transport.submit({ method: 'connect' })
        ports[0]!.receive({
            method: 'txChanged',
            params: { status: 'pending', commandId: 'c1' },
        })

        expect(handler).toHaveBeenCalledWith('txChanged', {
            status: 'pending',
            commandId: 'c1',
        })
    })

    it('reopens the notifications port after the background closed it', async () => {
        answer({ isConnected: true })
        await transport.submit({ method: 'connect' })
        ports[0]!.remoteDisconnect()

        answer({ connection: { isConnected: true } })
        await transport.submit({ method: 'status' })

        expect(ports).toHaveLength(2)
    })

    it('stops delivering to an unsubscribed handler', async () => {
        const handler = vi.fn()
        const unsubscribe = transport.onNotification!(handler)
        answer({ isConnected: true })
        await transport.submit({ method: 'connect' })

        unsubscribe()
        ports[0]!.receive({ method: 'accountsChanged', params: [] })

        expect(handler).not.toHaveBeenCalled()
    })
})
