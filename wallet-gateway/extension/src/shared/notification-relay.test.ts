// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import type { Browser } from 'wxt/browser'

import { asPort, type FakePort, fakePort } from '@/__tests__/fake-port.ts'

import {
    isConnectedResponse,
    NotificationRelay,
    type NotificationRelayOptions,
} from './notification-relay.ts'

const connectedStatus = {
    provider: { id: 'browser:ext:canton-wallet', providerType: 'browser' },
    connection: {
        isConnected: true,
        reason: 'OK',
        isNetworkConnected: true,
        networkReason: 'OK',
    },
}

describe('isConnectedResponse', () => {
    it.each([
        ['connect', { isConnected: true }, true],
        ['connect', { isConnected: false }, false],
        ['status', connectedStatus, true],
        [
            'status',
            {
                ...connectedStatus,
                connection: {
                    ...connectedStatus.connection,
                    isConnected: false,
                },
            },
            false,
        ],
        ['listAccounts', { isConnected: true }, false],
        ['connect', null, false],
        ['status', undefined, false],
    ])('%s → %j is %s', (method, result, expected) => {
        expect(isConnectedResponse(method, result)).toBe(expected)
    })
})

describe('NotificationRelay', () => {
    let ports: FakePort[]
    let connect: Mock<() => Browser.runtime.Port>
    let deliver: Mock<NotificationRelayOptions['deliver']>
    let relay: NotificationRelay

    const lastPort = () => ports[ports.length - 1]!

    beforeEach(() => {
        ports = []
        connect = vi.fn(() => {
            const port = fakePort()
            ports.push(port)
            return asPort(port)
        })
        deliver = vi.fn()
        relay = new NotificationRelay({ connect, deliver })
    })

    it('opens the port after a connected `connect` or `status` response', () => {
        relay.onResponse('listAccounts', [])
        relay.onResponse('connect', { isConnected: false })
        expect(connect).not.toHaveBeenCalled()

        relay.onResponse('connect', { isConnected: true })
        expect(connect).toHaveBeenCalledTimes(1)
        expect(relay.isOpen).toBe(true)
    })

    it('opens at most one port', () => {
        relay.onResponse('connect', { isConnected: true })
        relay.onResponse('status', connectedStatus)

        expect(connect).toHaveBeenCalledTimes(1)
    })

    it('delivers port messages as notifications', () => {
        relay.open()

        lastPort().receive({
            method: 'txChanged',
            params: { status: 'pending', commandId: 'c1' },
        })
        lastPort().receive({ method: 'connected' })

        expect(deliver.mock.calls).toEqual([
            ['txChanged', { status: 'pending', commandId: 'c1' }],
            ['connected', undefined],
        ])
    })

    it('drops non-structured params', () => {
        relay.open()

        lastPort().receive({ method: 'txChanged', params: 'not-an-object' })

        expect(deliver).not.toHaveBeenCalled()
    })

    it('reopens the port after the background closed it (e.g. on logout)', () => {
        relay.onResponse('connect', { isConnected: true })
        lastPort().remoteDisconnect()
        expect(relay.isOpen).toBe(false)

        relay.onResponse('connect', { isConnected: true })
        expect(connect).toHaveBeenCalledTimes(2)
        expect(relay.isOpen).toBe(true)
    })

    it('ignores a disconnect of a port it already replaced', () => {
        relay.open()
        const first = lastPort()
        relay.close()
        relay.open()

        first.remoteDisconnect()

        expect(relay.isOpen).toBe(true)
        expect(first.disconnect).toHaveBeenCalledTimes(1)
    })

    it('stays closed when the port cannot be opened', () => {
        connect.mockImplementationOnce(() => {
            throw new Error('Extension context invalidated.')
        })

        expect(() => relay.open()).not.toThrow()
        expect(relay.isOpen).toBe(false)
    })
})
