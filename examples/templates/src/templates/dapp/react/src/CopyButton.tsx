// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

export function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false)

    useEffect(() => {
        if (!copied) return
        const timeout = setTimeout(() => setCopied(false), 1500)
        return () => clearTimeout(timeout)
    }, [copied])

    return (
        <button
            type="button"
            className="btn"
            data-variant="ghost"
            data-size="icon-sm"
            aria-label={copied ? 'Copied' : 'Copy party ID'}
            onClick={() =>
                void navigator.clipboard.writeText(text).then(
                    () => setCopied(true),
                    () => setCopied(false)
                )
            }
        >
            {copied ? <Check className="text-emerald-500" /> : <Copy />}
        </button>
    )
}
