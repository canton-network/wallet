// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    errorCodes,
    providerErrors,
    rpcErrors,
} from '@canton-network/core-rpc-errors'
import { HttpTransport } from '@canton-network/core-rpc-transport'
import { docsUrl } from '@canton-network/core-wallet-ui-components'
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

const corsDocsUrl = docsUrl(
    'docs/wallet-gateway/operate/troubleshooting.mdx',
    'dapp-blocked-by-cors'
)
const remoteWalletDocsUrl = docsUrl(
    'docs/dapp-sdk/wallet-providers/remote-wallet.mdx'
)

describe('toWalletPickerError', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('names the URL and the dApp origin for an unreachable gateway, and links the CORS docs', async () => {
        const { message, hint, docsUrl } = toWalletPickerError(
            await unreachable(),
            remote,
            dappOrigin
        )

        expect(message).toContain(gatewayUrl)
        expect(hint).toContain(dappOrigin)
        expect(docsUrl).toBe(corsDocsUrl)
    })

    it('links the remote wallet docs for a 404', async () => {
        expect(
            toWalletPickerError(await httpError(404), remote, dappOrigin)
        ).toEqual({
            message: 'HTTP 404',
            hint: expect.any(String),
            docsUrl: remoteWalletDocsUrl,
        })
    })

    it('recognises errors from another copy of @metamask/rpc-errors', () => {
        const foreignError = Object.assign(new Error('Not Found'), {
            code: errorCodes.rpc.resourceNotFound,
            data: { status: 404, body: '' },
        })

        expect(
            toWalletPickerError(foreignError, remote, dappOrigin)
        ).toMatchObject({ docsUrl: remoteWalletDocsUrl })
    })

    it.each([401, 403, 408, 502, 503, 504])(
        'gives a hint without docs for HTTP %i',
        async (status) => {
            expect(
                toWalletPickerError(await httpError(status), remote, dappOrigin)
            ).toEqual({ message: `HTTP ${status}`, hint: expect.any(String) })
        }
    )

    it('adds the HTTP status to the status text', async () => {
        expect(
            toWalletPickerError(
                await httpError(500, 'Internal Server Error'),
                remote,
                dappOrigin
            )
        ).toEqual({ message: 'Internal Server Error (HTTP 500)' })
    })

    it('passes JSON-RPC errors from the gateway through', () => {
        const error = providerErrors.unauthorized('Session expired')

        expect(toWalletPickerError(error, remote, dappOrigin)).toEqual({
            message: error.message,
        })
    })

    it('gives no hint when the wallet times out', () => {
        const timeout = rpcErrors.resourceUnavailable('Timed out')

        expect(toWalletPickerError(timeout, remote, dappOrigin)).toEqual({
            message: timeout.message,
        })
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
            message: expect.any(String),
        })
    })
})
