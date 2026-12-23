// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { type SpliceMessage, WalletEvent } from '@canton-network/core-types'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createParentOriginManager } from './origin.ts'

const ack: SpliceMessage = {
    type: WalletEvent.SPLICE_WALLET_EXT_ACK,
    target: 'runtime-id',
}

describe('createParentOriginManager', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    function pageWithOrigin(origin: string) {
        const page = {
            origin,
            location: { origin },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            postMessage: vi.fn(),
        }
        vi.stubGlobal('window', page)
        return page
    }

    it("posts to the page's own origin", () => {
        const page = pageWithOrigin('https://dapp.example')

        createParentOriginManager().postMessage(ack, page.origin)

        expect(page.postMessage).toHaveBeenCalledExactlyOnceWith(
            ack,
            'https://dapp.example'
        )
    })

    it('does not post to a page with an opaque origin', () => {
        // 'null' can't be named as a postMessage target, and posting with
        // '*' would reach any origin, so the message is dropped instead.
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const page = pageWithOrigin('null')

        createParentOriginManager().postMessage(ack, page.origin)

        expect(page.postMessage).not.toHaveBeenCalled()
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            "Can't send the message as opaque origins are not supported.",
            { message: ack, origin: 'null' }
        )
    })
})
