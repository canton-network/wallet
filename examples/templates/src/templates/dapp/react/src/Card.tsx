// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { ReactNode } from 'react'

export function Card({
    title,
    description,
    action,
    footer,
    className = '',
    children,
}: {
    title: ReactNode
    description?: ReactNode
    action?: ReactNode
    footer?: ReactNode
    className?: string
    children?: ReactNode
}) {
    return (
        <div className={`card ${className}`}>
            <header>
                <h2 className="truncate">{title}</h2>
                {description && <p>{description}</p>}
                {action && <div className="card-action">{action}</div>}
            </header>
            {children && <section>{children}</section>}
            {footer && (
                <footer className="flex flex-wrap gap-2">{footer}</footer>
            )}
        </div>
    )
}
