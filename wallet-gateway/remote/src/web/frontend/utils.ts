// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    Toast,
    type ToastMessageType,
    toRelPath,
} from '@canton-network/core-wallet-ui-components'

export const showToast = (
    title: string,
    message: string,
    type: ToastMessageType
): void => {
    const toast = new Toast()
    toast.title = title
    toast.message = message
    toast.type = type
    document.body.appendChild(toast)
}

/** Resolves this Wallet Gateway instance's dApp API URL for clipboard copy. */
export async function fetchDappApiUrl(): Promise<string> {
    const defaultUrl = new URL(
        toRelPath('/api/v0/dapp'),
        window.location.origin
    ).toString()

    try {
        const response = await fetch(
            toRelPath('/.well-known/wallet-gateway-config'),
            { headers: { Accept: 'application/json' } }
        )
        if (!response.ok) {
            return defaultUrl
        }
        const config = (await response.json()) as { dappApiUrl?: string }
        return config.dappApiUrl || defaultUrl
    } catch {
        return defaultUrl
    }
}

const SCOPES_PARAM = 'scopes'

export function normalizeScopes(scopes: string[]): string[] {
    return [...new Set(scopes.map((scope) => scope.trim()).filter(Boolean))]
}

export function sameScopes(a: string[], b: string[]): boolean {
    const left = new Set(normalizeScopes(a))
    const right = new Set(normalizeScopes(b))
    return left.size === right.size && [...left].every((s) => right.has(s))
}

export function getRequestedScopesFromUrl(): string[] | undefined {
    const params = new URLSearchParams(window.location.search)
    if (!params.has(SCOPES_PARAM)) {
        return undefined
    }
    return normalizeScopes(params.getAll(SCOPES_PARAM))
}
