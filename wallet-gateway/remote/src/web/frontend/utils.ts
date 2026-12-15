// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    Toast,
    type ToastMessageType,
    toRelPath,
} from '@canton-network/core-wallet-ui-components'

import {
    CHANGE_STATUS_PARAM,
    CHANGE_STATUSES,
    type ChangeStatus,
} from './constants.ts'

/** The list page at `path`, confirming the change once it's open */
export const changedListHref = (path: string, status: ChangeStatus): string =>
    `${toRelPath(path)}?${CHANGE_STATUS_PARAM}=${status}`

/**
 * Confirms the change in the URL's CHANGE_STATUS_PARAM, once.
 * `entity` names what changed, e.g. "Network".
 */
export function showChangeToast(entity: string) {
    const url = new URL(window.location.href)
    const status = CHANGE_STATUSES.find(
        (s) => s === url.searchParams.get(CHANGE_STATUS_PARAM)
    )
    if (!status) return

    showToast(
        `${entity} ${status}`,
        status === 'saved'
            ? 'Your changes were saved.'
            : `The ${entity.toLowerCase()} was ${status}.`,
        'success'
    )
    url.searchParams.delete(CHANGE_STATUS_PARAM)
    window.history.replaceState({}, '', url.toString())
}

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
