// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Wallet } from 'lucide-react'

export function Header({ connected }: { connected: boolean }) {
    return (
        <header className="sticky top-0 z-10 border-b bg-background/70 backdrop-blur">
            <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-6">
                <span className="bg-brand flex size-8 items-center justify-center rounded-lg text-white shadow-sm">
                    <Wallet className="size-4" />
                </span>
                <span className="font-semibold">Canton dApp</span>
                <span className="badge ms-auto" data-variant="outline">
                    <span className="relative flex size-2">
                        {connected && (
                            <span className="absolute size-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                        )}
                        <span
                            className={`relative size-2 rounded-full ${connected ? 'bg-emerald-500' : 'bg-muted-foreground'}`}
                        />
                    </span>
                    {connected ? 'Connected' : 'Not connected'}
                </span>
            </div>
        </header>
    )
}
