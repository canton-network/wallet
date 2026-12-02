// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { WalletEvent } from '@canton-network/core-types'
import { describe, expect, it, vi } from 'vitest'

import { postToPage } from './notification-relay.ts'

describe('postToPage', () => {
    it('posts JSON-RPC notifications without an id to the page', () => {
        const postMessage = vi.fn()
        const deliver = postToPage({ postMessage }, 'runtime-id')

        deliver('txChanged', { status: 'pending', commandId: 'c1' })
        deliver('connected', undefined)

        expect(postMessage.mock.calls).toEqual([
            [
                {
                    type: WalletEvent.SPLICE_WALLET_REQUEST,
                    request: {
                        jsonrpc: '2.0',
                        method: 'txChanged',
                        params: { status: 'pending', commandId: 'c1' },
                    },
                    target: 'runtime-id',
                },
                '*',
            ],
            [
                {
                    type: WalletEvent.SPLICE_WALLET_REQUEST,
                    request: { jsonrpc: '2.0', method: 'connected' },
                    target: 'runtime-id',
                },
                '*',
            ],
        ])
    })
})
