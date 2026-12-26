// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

import { createKeepAlive, KEEP_ALIVE_MS } from './keep-alive.ts'

describe('createKeepAlive', () => {
    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('pings while anything holds it, until the last hold is released', () => {
        vi.useFakeTimers()
        // The fake browser doesn't implement getPlatformInfo.
        const ping = vi
            .spyOn(fakeBrowser.runtime, 'getPlatformInfo')
            .mockResolvedValue({} as never)
        const keepAlive = createKeepAlive()

        const first = keepAlive.hold()
        const second = keepAlive.hold()
        vi.advanceTimersByTime(KEEP_ALIVE_MS)
        expect(ping).toHaveBeenCalledTimes(1)

        // A second release of the same hold doesn't release the other.
        first()
        first()
        vi.advanceTimersByTime(KEEP_ALIVE_MS)
        expect(ping).toHaveBeenCalledTimes(2)

        second()
        vi.advanceTimersByTime(2 * KEEP_ALIVE_MS)
        expect(ping).toHaveBeenCalledTimes(2)
    })
})
