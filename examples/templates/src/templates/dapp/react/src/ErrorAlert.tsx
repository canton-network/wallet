// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { CircleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'

export function ErrorAlert({ error }: { error: Error | undefined }) {
    const [notification, setNotification] = useState<Error>()
    const [visible, setVisible] = useState(false)

    useEffect(() => {
        if (error) setNotification(error)
        setVisible(!!error)
    }, [error])

    useEffect(() => {
        if (!visible || !notification) return
        const timeout = setTimeout(() => setVisible(false), 5000)
        return () => clearTimeout(timeout)
    }, [notification, visible])

    if (!notification) return null
    return (
        <div
            className="error-container fixed right-4 bottom-4 z-20 w-96 max-w-[calc(100%-2rem)]"
            inert={!visible}
            onTransitionEnd={() => {
                if (!visible) setNotification(undefined)
            }}
        >
            <div className="alert shadow-lg" data-variant="destructive">
                <CircleAlert />
                <h2>Something went wrong</h2>
                <section className="break-words">
                    <span role="alert">{notification.message}</span>
                </section>
                <footer>
                    <button
                        type="button"
                        className="btn"
                        data-variant="ghost"
                        data-size="icon-sm"
                        aria-label="Dismiss error"
                        onClick={() => setVisible(false)}
                    >
                        <X />
                    </button>
                </footer>
            </div>
        </div>
    )
}
