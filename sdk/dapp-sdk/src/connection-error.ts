// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { errorCodes } from '@canton-network/core-rpc-errors'
import type { HttpErrorData } from '@canton-network/core-rpc-transport'
import type {
    WalletPickerError,
    WalletPickerResult,
} from '@canton-network/core-types'
import { docsUrl } from '@canton-network/core-wallet-ui-components'

const CORS_DOCS_URL = docsUrl(
    'docs/wallet-gateway/operate/troubleshooting.mdx',
    'dapp-blocked-by-cors'
)
const REMOTE_WALLET_DOCS_URL = docsUrl(
    'docs/dapp-sdk/wallet-providers/remote-wallet.mdx'
)

/**
 * The parts of a JSON-RPC error from HttpTransport that tell what went wrong.
 * It sets `status` for an HTTP error response, and `cause` to the TypeError fetch rejected with when it got no response.
 */
type TransportError = {
    code?: unknown
    data?: Partial<HttpErrorData> & { cause?: unknown }
}

/**
 * What the wallet picker tells the user when connecting to `picked` failed.
 * Remote gateways get a hint on how to fix the most common setup mistakes.
 */
export const toWalletPickerError = (
    error: unknown,
    picked: Pick<WalletPickerResult, 'type' | 'url'>,
    dappOrigin: string
): WalletPickerError => {
    const errorMessage =
        error instanceof Error && error.message.trim().length > 0
            ? error.message
            : 'Failed to connect wallet'
    // Not `instanceof JsonRpcError`, which fails for errors from another copy of @metamask/rpc-errors
    const { code, data } = (error ?? {}) as TransportError
    const status = data?.status
    const message =
        status === undefined || errorMessage === `HTTP ${status}`
            ? errorMessage
            : `${errorMessage} (HTTP ${status})`

    const gatewayUrl = picked.type === 'remote' ? picked.url : undefined
    if (!gatewayUrl) return { message }

    if (status === undefined) {
        if (
            code !== errorCodes.rpc.resourceUnavailable ||
            !(data?.cause instanceof TypeError)
        ) {
            // A JSON-RPC error from the gateway, or not a JSON-RPC error
            return { message }
        }
        return {
            message: `Can't reach the Wallet Gateway at ${gatewayUrl}`,
            hint: `Check that the URL is correct and the gateway is running. If it is, make sure the gateway allows requests from this app (${dappOrigin}) in allowedOrigins.`,
            docsUrl: CORS_DOCS_URL,
        }
    }

    switch (code) {
        case errorCodes.rpc.resourceNotFound:
            return {
                message,
                hint: 'Check the URL points to the Wallet Gateway\'s dApp API. You can copy it from the gateway menu ("dApp API URL").',
                docsUrl: REMOTE_WALLET_DOCS_URL,
            }
        case errorCodes.provider.unauthorized:
            return {
                message,
                hint: 'The Wallet Gateway refused the request. Check that this app is allowed to connect.',
            }
        case errorCodes.rpc.resourceUnavailable:
            return {
                message,
                hint: "The Wallet Gateway, or a proxy in front of it, is unavailable. Check that it's running, then try again.",
            }
        default:
            return { message }
    }
}
