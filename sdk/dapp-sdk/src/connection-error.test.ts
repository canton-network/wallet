// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    errorCodes,
    providerErrors,
    rpcErrors,
} from '@canton-network/core-rpc-errors'
import { HttpTransport } from '@canton-network/core-rpc-transport'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { toWalletPickerError } from './connection-error.ts'

const gatewayUrl = 'https://gateway.test/api/v0/dapp'
const remote = { type: 'remote', url: gatewayUrl }
const dappOrigin = 'https://dapp.test'

/** The error HttpTransport throws when fetch settles like `fetchMock` */
const transportError = async (
    fetchMock: () => Promise<Response>
): Promise<unknown> => {
    vi.stubGlobal('fetch', vi.fn(fetchMock))
    return new HttpTransport(new URL(gatewayUrl))
        .submit({ method: 'connect' })
        .then(
            () => expect.unreachable(),
            (error: unknown) => error
        )
}

const httpError = (status: number, statusText = '') =>
    transportError(async () => new Response('', { status, statusText }))

const unreachable = () =>
    transportError(async () => {
        throw new TypeError('Failed to fetch')
    })

describe('toWalletPickerError', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('points an unreachable gateway to its URL, the CORS setup and the docs', async () => {
        expect(
            toWalletPickerError(await unreachable(), remote, dappOrigin)
        ).toEqual({
            message: `Can't reach the Wallet Gateway at ${gatewayUrl}`,
            hint: 'Check that the URL is correct and the gateway is running. If it is, make sure the gateway allows requests from this app (https://dapp.test) in allowedOrigins.',
            docsUrl:
                'https://docs.canton.network/integrations/wallet-gateway/operate/troubleshooting#dapp-blocked-by-cors',
        })
    })

    it('points a 404 to the dApp API URL of the gateway', async () => {
        expect(
            toWalletPickerError(
                await httpError(404, 'Not Found'),
                remote,
                dappOrigin
            )
        ).toEqual({
            message: 'Not Found (HTTP 404)',
            hint: 'Check the URL points to the Wallet Gateway\'s dApp API. You can copy it from the gateway menu ("dApp API URL").',
            docsUrl:
                'https://docs.canton.network/sdks-tools/sdks/dapp-sdk/wallet-providers/remote-wallet',
        })
    })

    it.each([401, 403])(
        'explains a refused request (HTTP %i)',
        async (status) => {
            expect(
                toWalletPickerError(await httpError(status), remote, dappOrigin)
            ).toEqual({
                message: `HTTP ${status}`,
                hint: 'The Wallet Gateway refused the request. Check that this app is allowed to connect.',
            })
        }
    )

    it.each([408, 502, 503, 504])(
        'explains an unavailable gateway (HTTP %i)',
        async (status) => {
            expect(
                toWalletPickerError(
                    await httpError(status, 'Unavailable'),
                    remote,
                    dappOrigin
                )
            ).toEqual({
                message: `Unavailable (HTTP ${status})`,
                hint: "The Wallet Gateway, or a proxy in front of it, is unavailable. Check that it's running, then try again.",
            })
        }
    )

    it('recognises errors from another copy of @metamask/rpc-errors', () => {
        const foreignError = Object.assign(new Error('Not Found'), {
            code: errorCodes.rpc.resourceNotFound,
            data: { status: 404, body: '' },
        })

        expect(
            toWalletPickerError(foreignError, remote, dappOrigin)
        ).toMatchObject({
            message: 'Not Found (HTTP 404)',
            hint: expect.stringContaining("Wallet Gateway's dApp API"),
        })
    })

    it('shows other HTTP errors with their status only', async () => {
        expect(
            toWalletPickerError(
                await httpError(500, 'Internal Server Error'),
                remote,
                dappOrigin
            )
        ).toEqual({ message: 'Internal Server Error (HTTP 500)' })
    })

    it('shows JSON-RPC errors from the gateway as they are', () => {
        expect(
            toWalletPickerError(
                providerErrors.unauthorized('Session expired'),
                remote,
                dappOrigin
            )
        ).toEqual({ message: 'Session expired' })
    })

    it('gives no hint when the wallet times out', () => {
        expect(
            toWalletPickerError(
                rpcErrors.resourceUnavailable('Timeout waiting for connection'),
                remote,
                dappOrigin
            )
        ).toEqual({ message: 'Timeout waiting for connection' })
    })

    it('gives no hint for wallets that are not a remote gateway', async () => {
        const error = await unreachable()

        expect(
            toWalletPickerError(error, { type: 'browser' }, dappOrigin)
        ).toEqual({ message: 'Failed to fetch' })
        expect(
            toWalletPickerError(error, { type: 'remote' }, dappOrigin)
        ).toEqual({ message: 'Failed to fetch' })
    })

    it('shows other errors by their message', () => {
        expect(
            toWalletPickerError(new Error('User rejected'), remote, dappOrigin)
        ).toEqual({ message: 'User rejected' })
    })

    it('falls back to a generic message', () => {
        expect(toWalletPickerError('nope', remote, dappOrigin)).toEqual({
            message: 'Failed to connect wallet',
        })
    })
})
