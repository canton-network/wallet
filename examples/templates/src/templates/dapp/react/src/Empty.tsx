// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'

export function Empty({
    title,
    children,
}: {
    title: string
    children: ReactNode
}) {
    return (
        <div className="empty border">
            <header>
                <figure>
                    <Inbox />
                </figure>
                <h3>{title}</h3>
                <p>{children}</p>
            </header>
        </div>
    )
}
