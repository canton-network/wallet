// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { ParentWindowOriginManager } from '@canton-network/core-origin-manager'
import type { WalletPickerError } from '@canton-network/core-types'

import type {
    WalletPickerConnectStatus,
    WalletPickerEntry,
    WalletPickerResult,
} from '../components/wallet-picker.ts'
import { popup } from './popup.ts'
// oxlint-disable-next-line import/default -- the plugin exports the bundled source
import walletPickerScript from './wallet-picker.popup.ts?bundled-script'

let activeWalletPickerWindow: WindowProxy | undefined

/**
 * Origin manager for messages exchanged with the picker popup. The picker is
 * rendered from a blob URL of this page, so it shares its origin, which is
 * trusted up front: no handshake is needed, so none is listened for.
 */
const createPickerOriginManager = (
    win: WindowProxy
): ParentWindowOriginManager => {
    const originManager = new ParentWindowOriginManager({
        childWindow: win,
        trustedOrigins: [window.location.origin],
    })
    originManager.removeListener()
    return originManager
}

const postWalletPickerStatus = (payload: WalletPickerConnectStatus): void => {
    const win = activeWalletPickerWindow
    if (!win || win.closed) return

    try {
        if (win.location.origin !== window.location.origin) {
            return
        }
        createPickerOriginManager(win).postMessage(
            payload,
            window.location.origin
        )
    } catch {
        // best-effort UI notification
    }
}

export const notifyWalletPickerConnected = (
    reuseGlobalWalletPopup?: boolean
): void => {
    postWalletPickerStatus({
        messageType: 'SPLICE_WALLET_PICKER_CONNECT_STATUS',
        status: 'connected',
    })

    if (reuseGlobalWalletPopup) return

    queueMicrotask(() => {
        const win = activeWalletPickerWindow
        if (!win || win.closed) return
        try {
            win.close()
        } catch {
            // ignore
        }
        activeWalletPickerWindow = undefined
    })
}

export const notifyWalletPickerError = (error: WalletPickerError): void => {
    postWalletPickerStatus({
        messageType: 'SPLICE_WALLET_PICKER_CONNECT_STATUS',
        status: 'error',
        ...error,
    })
}

const awaitWalletPickerSelection = (
    win: WindowProxy
): Promise<WalletPickerResult> => {
    const originManager = createPickerOriginManager(win)

    return new Promise<WalletPickerResult>((resolve, reject) => {
        const interval = setInterval(() => {
            if (win.closed) {
                cleanup()
                reject(new Error('User closed the wallet picker'))
            }
        }, 500)

        const cleanup = (): void => {
            clearInterval(interval)
            window.removeEventListener('message', onMessage)
        }

        const onMessage = (event: MessageEvent): void => {
            if (
                !originManager.assert(event.origin) ||
                event.data?.messageType !== 'SPLICE_WALLET_PICKER_RESULT'
            ) {
                return
            }

            cleanup()
            resolve({
                providerId: event.data.providerId,
                name: event.data.name,
                type: event.data.walletType,
                url: event.data.url,
                reuseGlobalWalletPopup: event.data.reuseGlobalWalletPopup,
            })
        }

        window.addEventListener('message', onMessage)
    })
}

export const isWalletPickerOpen = (): boolean =>
    activeWalletPickerWindow !== undefined && !activeWalletPickerWindow.closed

export const waitForWalletPickerRetrySelection =
    async (): Promise<WalletPickerResult> => {
        const win = activeWalletPickerWindow
        if (!win || win.closed) {
            throw new Error('Wallet picker is not open')
        }

        return await awaitWalletPickerSelection(win)
    }

/**
 * Opens a wallet picker popup and resolves with the user's selection.
 *
 * Wallet entries are passed via localStorage and the user's choice is
 * communicated back via postMessage.
 */
export async function pickWallet(
    entries: WalletPickerEntry[]
): Promise<WalletPickerResult> {
    localStorage.setItem(
        'splice_wallet_picker_entries',
        JSON.stringify(entries)
    )

    const win = popup.open(
        { script: walletPickerScript },
        {
            title: 'Connect a wallet',
        }
    )
    activeWalletPickerWindow = win

    return await awaitWalletPickerSelection(win)
}
