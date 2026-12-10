// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { browser } from 'wxt/browser'

/**
 * How often the worker calls an extension API while something holds it.
 * Chrome stops an idle service worker after 30 seconds, and any extension
 * API call resets that timer.
 */
export const KEEP_ALIVE_MS = 20_000

const ignore = () => {}

export interface KeepAlive {
    /**
     * Keeps the service worker running until the returned function is
     * called. Calling it again does nothing.
     */
    hold(): () => void
}

/**
 * Keeps the service worker running while any prompt, or the work that
 * follows the user's answer, holds it, so neither is lost.
 */
export function createKeepAlive(): KeepAlive {
    let holds = 0
    let timer: ReturnType<typeof setInterval> | undefined
    return {
        hold() {
            holds += 1
            timer ??= setInterval(
                () => void browser.runtime.getPlatformInfo().catch(ignore),
                KEEP_ALIVE_MS
            )
            let released = false
            return () => {
                if (released) return
                released = true
                holds -= 1
                if (holds === 0) {
                    clearInterval(timer)
                    timer = undefined
                }
            }
        },
    }
}
