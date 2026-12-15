// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState } from 'react'

/**
 * The entries of `items` on the current page. The page stays in range when
 * the list gets shorter.
 */
export function usePage<T>(items: T[] | undefined, pageSize: number) {
    const [page, setPage] = useState(1)
    const total = items?.length ?? 0
    const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)))
    const start = (current - 1) * pageSize
    return {
        page: current,
        setPage,
        total,
        pageItems: items?.slice(start, start + pageSize) ?? [],
    }
}
