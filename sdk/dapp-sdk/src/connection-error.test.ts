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

const fromAnotherCopy = () =>
    Object.assign(new Error('Not Found'), {
        code: errorCodes.rpc.resourceNotFound,
        data: { status: 404, body: '' },
    })

const withDocs = { hint: true, docs: true }
const hintOnly = { hint: true, docs: false }
const neither = { hint: false, docs: false }

describe('toWalletPickerError', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it.each<[string, () => unknown, typeof neither]>([
        ['no response', unreachable, withDocs],
        ['HTTP 404', () => httpError(404), withDocs],
        ['HTTP 404 from another copy of rpc-errors', fromAnotherCopy, withDocs],
        ['HTTP 401', () => httpError(401), hintOnly],
        ['HTTP 403', () => httpError(403), hintOnly],
        ['HTTP 408', () => httpError(408), hintOnly],
        ['HTTP 502', () => httpError(502), hintOnly],
        ['HTTP 503', () => httpError(503), hintOnly],
        ['HTTP 504', () => httpError(504), hintOnly],
        ['HTTP 500', () => httpError(500), neither],
        [
            'a JSON-RPC error from the gateway',
            () => providerErrors.unauthorized('Session expired'),
            neither,
        ],
        [
            'a JSON-RPC error from the gateway about a downstream failure',
            () =>
                transportError(
                    async () =>
                        new Response(
                            JSON.stringify({
                                jsonrpc: '2.0',
                                id: '1',
                                error: rpcErrors
                                    .resourceUnavailable({
                                        message: 'Ledger unavailable',
                                        data: { cause: 'ECONNREFUSED' },
                                    })
                                    .serialize(),
                            }),
                            { status: 503 }
                        )
                ),
            neither,
        ],
        [
            'a timeout',
            () => rpcErrors.resourceUnavailable('Timed out'),
            neither,
        ],
        ['any other error', () => new Error('User rejected'), neither],
        ['null', () => null, neither],
        ['undefined', () => undefined, neither],
        [
            'a string-valued error code',
            () => ({
                code: String(errorCodes.rpc.resourceNotFound),
                data: { status: 404 },
            }),
            neither,
        ],
        ['a thrown non-error', () => 'nope', neither],
    ])('%s', async (_, makeError, expected) => {
        const { hint, docsUrl } = toWalletPickerError(
            await makeError(),
            remote,
            dappOrigin
        )

        expect({ hint: !!hint, docs: !!docsUrl }).toEqual(expected)
    })

    it('names the wallet URL and the dApp origin when it gets no response', async () => {
        const { message, hint } = toWalletPickerError(
            await unreachable(),
            remote,
            dappOrigin
        )

        expect(message).toContain(gatewayUrl)
        expect(hint).toContain(dappOrigin)
    })

    it('adds the HTTP status to the message unless it is already there', async () => {
        expect(
            toWalletPickerError(
                await httpError(500, 'Server Error'),
                remote,
                dappOrigin
            ).message
        ).toBe('Server Error (HTTP 500)')
        expect(
            toWalletPickerError(await httpError(500), remote, dappOrigin)
                .message
        ).toBe('HTTP 500')
    })

    it('passes the error through for wallets that are not remote', async () => {
        const error = await unreachable()

        expect(
            toWalletPickerError(error, { type: 'browser' }, dappOrigin)
        ).toEqual({ message: 'Failed to fetch' })
        expect(
            toWalletPickerError(error, { type: 'remote' }, dappOrigin)
        ).toEqual({ message: 'Failed to fetch' })
    })
})
