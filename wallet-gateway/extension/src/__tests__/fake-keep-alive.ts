// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { KeepAlive } from '@/background/keep-alive.ts'

/** A keep-alive that counts its unreleased holds. */
export function fakeKeepAlive(): KeepAlive & { held(): number } {
    let held = 0
    return {
        hold() {
            held += 1
            let released = false
            return () => {
                if (released) return
                released = true
                held -= 1
            }
        },
        held: () => held,
    }
}
