// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    HashingSchemeVersion,
    PreparedTransaction,
} from '@canton-network/core-ledger-proto'
import {
    TxHashingError,
    type TxHashingErrorCode,
} from '@canton-network/core-tx-hashing'
import { base64ToBytes } from '@canton-network/core-types'
import { describe, it, vi, expect } from 'vitest'

import { capabilities } from '../../__tests__/mocks.ts'
import { SDKError, SDKErrorHandler } from '../../error/index.ts'
import type { SDKContext } from '../../init/types/context.ts'
import { SDKLogger } from '../../logger/index.ts'
import { SDKUtilsNamespace } from './index.ts'
import { parseAssets, ParsedURL } from './url.ts'

const makeProvider = (overrides: Record<string, unknown> = {}) => ({
    request: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    off: vi.fn(),
    ...overrides,
})

const ctx: SDKContext = {
    ledgerProvider: makeProvider(),
    userId: 'ledger-api-user',
    logger: new SDKLogger('console'),
    error: new SDKErrorHandler(new SDKLogger('console')),
    defaultSynchronizerId: 'synchronizerId',
}

const amuletAsset = {
    id: 'Amulet',
    displayName: 'Amulet',
    symbol: 'CC',
    registryUrl: new URL('http://registry.com'),
    admin: 'adminParty:123',
    paused: false,
    decimals: 10,
    capabilities,
}

const testAsset = {
    id: 'test',
    displayName: 'test',
    symbol: 'test',
    registryUrl: new URL('http://registry.com'),
    admin: 'adminParty:123',
    paused: false,
    decimals: 10,
    capabilities,
}

const pingTx =
    'CoQGCgMyLjESATAa1QUKATDCPs4FCssFCgMyLjESQjAwODM2ZmE0NzAxNmQ4OWJmZWRlNjM5NzlhZDA0OTJkZWI3OGQ5Yzc4MDYzNWNiNDhlMTdhYWE5YjRlNGE2OTczOBoiY2FudG9uLWJ1aWx0aW4tYWRtaW4td29ya2Zsb3ctcGluZyJeCkBkZTJjYzJmOTBlYjUyMzQxNGZmNTRlODk5OTUxZGFkZDg3ODlhNGMwN2UwZjcxZjZkNmM5ZWFmNTdkNDEyYTU0EhRDYW50b24uSW50ZXJuYWwuUGluZxoEUGluZyrVAnLSAgpeCkBkZTJjYzJmOTBlYjUyMzQxNGZmNTRlODk5OTUxZGFkZDg3ODlhNGMwN2UwZjcxZjZkNmM5ZWFmNTdkNDEyYTU0EhRDYW50b24uSW50ZXJuYWwuUGluZxoEUGluZxIsCgJpZBImQiQwNGQ4ODdkZC0xNWI4LTQ5NTQtOGI3OS1hODUzODExY2U3Y2YSYAoJaW5pdGlhdG9yElM6UXYxLTAxLWFsaWNlOjoxMjIwZWUyNjI0MTkwODM0ZGRkZjI4ZjE5NDY4NWFjZWU4ZjAwY2JkZTllZTBkMjExZGFlMjc3ZjRkNzk5ODg0ZjI4ORJgCglyZXNwb25kZXISUzpRdjEtMDEtYWxpY2U6OjEyMjBlZTI2MjQxOTA4MzRkZGRmMjhmMTk0Njg1YWNlZThmMDBjYmRlOWVlMGQyMTFkYWUyNzdmNGQ3OTk4ODRmMjg5MlF2MS0wMS1hbGljZTo6MTIyMGVlMjYyNDE5MDgzNGRkZGYyOGYxOTQ2ODVhY2VlOGYwMGNiZGU5ZWUwZDIxMWRhZTI3N2Y0ZDc5OTg4NGYyODk6UXYxLTAxLWFsaWNlOjoxMjIwZWUyNjI0MTkwODM0ZGRkZjI4ZjE5NDY4NWFjZWU4ZjAwY2JkZTllZTBkMjExZGFlMjc3ZjRkNzk5ODg0ZjI4OSIiEiC8zzmuPyGPcD7usKyRMqdiVWlRskpjZ3ZiBoyD9maILhL/ARJ5ClF2MS0wMS1hbGljZTo6MTIyMGVlMjYyNDE5MDgzNGRkZGYyOGYxOTQ2ODVhY2VlOGYwMGNiZGU5ZWUwZDIxMWRhZTI3N2Y0ZDc5OTg4NGYyODkSJDUxMjFkMTIwLTNjNTMtNDEwMy04NmFhLTdhM2VhNjZlYzQ2NRpTZ2xvYmFsLWRvbWFpbjo6MTIyMGI5NTM5MWNkMDNlMTE4NzFkNTRlOTBjMjAyNTc1ZDI5ZTc2YzI2NWRkMzg4YjhhZmIwNWFhZDU0ZDY3MGRmYzYqJDhiOTBhNDQ4LTFmZmEtNDA0OS04NTNlLWY4YjRmZTg1M2RjMjCwqJjB5v+UAw=='
const topologyTx = [
    'CvEBCAEQARrqAUrnAQpPdjEtMDEtYm9iOjoxMjIwMjdlYjczZGRiODBhYTY0MWE2ZDQwZjhjY2I2MWU0MzIyMjFjZjdlZTI3NTJlMzAxZGIzMWMxYzZmMGRhZGYzNRABGlUKUXBhcnRpY2lwYW50OjoxMjIwOWIxZDBkZDhiMjVlMjAwMmE0NTJiOTlkNGJjMGRlZmVhZDY0ZmQ3YTkyNWEzY2I1MGM3MDJhMDYxNTQyNzVhZBACMjsKNxAEGiwwKjAFBgMrZXADIQCQesJGtB8HQ/zNPGhX6gG/fnapj7qC1nSAoXEMIWR3mCoDAQUEMAEQARAe',
]
// core/signing-bitgo/src/bitgo.test.ts, TRANSACTION_TX: its hash is the one
// BitGo signed, TRANSACTION_SIGNED_MSG.payload
const bitgoTx =
    'CrYHCgMyLjESATAahwcKATDCPoAHCv0GCgMyLjESQjAwNmVlMWI3MDg4OGI1Y2E3ODZiZDU4MTc2OGMwOGYyMTA2Yjc0MzU1MGU5MDM1YTNlNmNmNTI4NGJhYjJkMTUxORoNc3BsaWNlLXdhbGxldCKCAQpAZjc5OWE1OGZhNTNkZmU0OGJhZTUyYmQ1ZGJjYzJiNTc4YTdkNGRmZWUzYWUzZjRlYjc2MzVmZTlhOGNjNjdkMxIhU3BsaWNlLldhbGxldC5UcmFuc2ZlclByZWFwcHJvdmFsGhtUcmFuc2ZlclByZWFwcHJvdmFsUHJvcG9zYWwqqgNypwMKggEKQGY3OTlhNThmYTUzZGZlNDhiYWU1MmJkNWRiY2MyYjU3OGE3ZDRkZmVlM2FlM2Y0ZWI3NjM1ZmU5YThjYzY3ZDMSIVNwbGljZS5XYWxsZXQuVHJhbnNmZXJQcmVhcHByb3ZhbBobVHJhbnNmZXJQcmVhcHByb3ZhbFByb3Bvc2FsElkKCHJlY2VpdmVyEk06SzEyMjA2OjoxMjIwNjZjM2IwZWQ3ZTQ4Nzk1NzlkNTNhMGYwNGNhYmY1NDg5NWZjNGI0MTA4NzdhZGY4OGU2MWI2ODk5OWI2ZTM4ZBJlCghwcm92aWRlchJZOldiaXRnby12YWxpZGF0b3ItMTo6MTIyMDY4NDI2MDE3ODBmZGRlZjQ2N2JhZmEyZTA1MGNhYTk5MjNhNGQyOWJmYzM0NTRjNzcxNmE3MDBlZTkyMWVmMGMSXgoLZXhwZWN0ZWREc28ST1JNCks6SURTTzo6MTIyMGYyMmE4YjhmMmQ4MTNjMjViOWE2ODRkYzRkZDUyYjUzMmEwMTc0ZDhlNzNhMTNjZGYyYmFhYmZmZjc1MTgzMzcySzEyMjA2OjoxMjIwNjZjM2IwZWQ3ZTQ4Nzk1NzlkNTNhMGYwNGNhYmY1NDg5NWZjNGI0MTA4NzdhZGY4OGU2MWI2ODk5OWI2ZTM4ZDpLMTIyMDY6OjEyMjA2NmMzYjBlZDdlNDg3OTU3OWQ1M2EwZjA0Y2FiZjU0ODk1ZmM0YjQxMDg3N2FkZjg4ZTYxYjY4OTk5YjZlMzhkOldiaXRnby12YWxpZGF0b3ItMTo6MTIyMDY4NDI2MDE3ODBmZGRlZjQ2N2JhZmEyZTA1MGNhYTk5MjNhNGQyOWJmYzM0NTRjNzcxNmE3MDBlZTkyMWVmMGMiIhIgiZHCTklv38y4B+If2FRvOAU3toMMkJ1HiW+9+4NLeKQSoAISkwEKSzEyMjA2OjoxMjIwNjZjM2IwZWQ3ZTQ4Nzk1NzlkNTNhMGYwNGNhYmY1NDg5NWZjNGI0MTA4NzdhZGY4OGU2MWI2ODk5OWI2ZTM4ZBJEMTIyMDY2YzNiMGVkN2U0ODc5NTc5ZDUzYTBmMDRjYWJmNTQ4OTVmYzRiNDEwODc3YWRmODhlNjFiNjg5OTliNmUzOGQaWWdsb2JhbC1kb21haW46OjEyMjBmMjJhOGI4ZjJkODEzYzI1YjlhNjg0ZGM0ZGQ1MmI1MzJhMDE3NGQ4ZTczYTEzY2RmMmJhYWJmZmY3NTE4MzM3OjozNS0yKiQzNGM5YzhmYi03NjJmLTQ4MjEtYWMzMy1mYWI3NWZkNWNkOWIwktLKp63ZlQM='
// From core/tx-hashing/vectors/v3/v3-max-record-time.json, a prepare response
// of Canton 3.5.10 under hashing scheme V3
const v3Tx =
    'Ct8ECgMyLjESATAasAQKATDCPqkECqYECgMyLjESQjAwYjBmZDE2MDYwNjdiMDA3OTRlYjBmMzFhYWJmYjU3NjliNDBjMmFkNzVlNjg4MzA4MjQ5YTY1MzI2ZDdlZGM5ZRoMaGFzaC12ZWN0b3JzIlYKQDdhYzA2NTBlZjRkMzg2YTQyYmNiYzdmZTEyOWY0MTgwNmRhYTA0MDYzZmYwOTcwYTVhM2NkZDZmNGY4MjllNjgSC0hhc2hWZWN0b3JzGgVQbGFpbirAAXK9AQpWCkA3YWMwNjUwZWY0ZDM4NmE0MmJjYmM3ZmUxMjlmNDE4MDZkYWEwNDA2M2ZmMDk3MGE1YTNjZGQ2ZjRmODI5ZTY4EgtIYXNoVmVjdG9ycxoFUGxhaW4SYwoFb3duZXISWjpYaGFzaC12ZWN0b3JzLW93bmVyOjoxMjIwZWQzYjIxNzQ1NGJiNmRmNzE1MzlkODExOWQ2NzkyMTBlZjUyOGNhOGQzNjcxMTc3OWViMDlkNWQ3MzM3YjA5NTJYaGFzaC12ZWN0b3JzLW93bmVyOjoxMjIwZWQzYjIxNzQ1NGJiNmRmNzE1MzlkODExOWQ2NzkyMTBlZjUyOGNhOGQzNjcxMTc3OWViMDlkNWQ3MzM3YjA5NTpYaGFzaC12ZWN0b3JzLW93bmVyOjoxMjIwZWQzYjIxNzQ1NGJiNmRmNzE1MzlkODExOWQ2NzkyMTBlZjUyOGNhOGQzNjcxMTc3OWViMDlkNWQ3MzM3YjA5NSIiEiCRwVu8/ZRfekahF6ue0nlRXLjtZSzBMz6VH6pUGup65xKPAhKAAQpYaGFzaC12ZWN0b3JzLW93bmVyOjoxMjIwZWQzYjIxNzQ1NGJiNmRmNzE1MzlkODExOWQ2NzkyMTBlZjUyOGNhOGQzNjcxMTc3OWViMDlkNWQ3MzM3YjA5NRIkNWFiYzYyYjUtY2E1Zi00MTNiLWFiZTYtYWU3NWE2ZWU0OWQ4GlJ3YWxsZXQ6OjEyMjBlN2IyM2VhNTJlYjVjNjcyZmIwYjFjZGJjOTE2OTIyZmZlZDNkZDc2NzZjMjIzYTYwNTY2NDMxNWUyZDQzZWRkOjozNS0wKiQzZDllYTI4Ni0zN2M1LTRjZjQtYjAyNS1mNDVhMjZhZmRlMmYwzbz/lvrTlwNYgMvNy4fUlwM='

const isBrowserEnv = typeof process === 'undefined'
describe('utils package', () => {
    it('tests ParsedURL with string input', () => {
        const urlAsString = 'http://registry.com/path'
        const parsedUrlAsString = new ParsedURL(ctx, urlAsString)
        expect(parsedUrlAsString.href).toBe('http://registry.com/path')
        expect(parsedUrlAsString).toBeInstanceOf(URL)
    })

    it('tests ParsedURL with URL input', () => {
        const urlAsString = new URL('http://registry.com/path')
        const parsedUrlAsString = new ParsedURL(ctx, urlAsString)
        expect(parsedUrlAsString.href).toBe('http://registry.com/path')
        expect(parsedUrlAsString).toBeInstanceOf(URL)
    })

    it('tests ParsedURL with bad input', () => {
        const urlAsString = 'registry.com'

        let thrownError
        try {
            new ParsedURL(ctx, urlAsString)
        } catch (e) {
            thrownError = e as SDKError
        }

        expect(thrownError).toBeDefined()
        expect(thrownError).toBeInstanceOf(SDKError)
        if (thrownError) {
            const err = thrownError as SDKError
            expect(err.context.type).toBe('BadRequest')
            expect(err.context.message).toBe(
                'Invalid URL provided registry.com.'
            )
        }
    })

    it('parses assets with valid registry urls', () => {
        const assets = [amuletAsset, testAsset]
        const result = parseAssets(ctx, assets)
        expect(result).toHaveLength(2)
        result.forEach((r, i) => {
            expect(r.registryUrl).toBeInstanceOf(ParsedURL)
            expect(r.registryUrl.href).toBe('http://registry.com/')
            expect(r.id).toBe(assets[i].id)
        })
    })

    it('throws error for bad asset registry url', () => {
        const asset = {
            id: 'test',
            displayName: 'test',
            symbol: 'test',
            // deliberately invalid: registries are external input
            registryUrl: 'reg.com' as unknown as URL,
            admin: 'adminParty:123',
            paused: false,
            decimals: 10,
            capabilities,
        }

        expect(() => parseAssets(ctx, [asset])).toThrow()
    })

    it('throws error for asset missing admin party', () => {
        const asset = {
            id: 'test',
            displayName: 'test',
            symbol: 'test',
            registryUrl: new URL('http://registry.com'),
            admin: undefined as unknown as string,
            paused: false,
            decimals: 10,
            capabilities,
        }

        let thrownError
        try {
            parseAssets(ctx, [asset])
        } catch (e) {
            thrownError = e as SDKError
        }

        expect(thrownError).toBeDefined()
        expect(thrownError).toBeInstanceOf(SDKError)
        if (thrownError) {
            const err = thrownError as SDKError
            expect(err.context.type).toBe('Unexpected')
            expect(err.context.message).toBe(
                'Registry response for asset "test" is missing the "admin" (DSO) party.'
            )
        }
    })

    it('tests ping service', () => {
        const utils = new SDKUtilsNamespace({
            logger: new SDKLogger('console'),
            error: new SDKErrorHandler(new SDKLogger('console')),
        })

        const ping = utils.ping.create([
            {
                initiator: 'alice::abc',
                responder: 'bob::def',
                id: 'c5977c20-5078-46b0-ad3d-eef9b27ec981',
            },
        ])

        expect(ping).toStrictEqual([
            {
                CreateCommand: {
                    createArguments: {
                        id: 'c5977c20-5078-46b0-ad3d-eef9b27ec981',
                        initiator: 'alice::abc',
                        responder: 'bob::def',
                    },
                    templateId:
                        '#canton-builtin-admin-workflow-ping:Canton.Internal.Ping:Ping',
                },
            },
        ])
    })

    it.skipIf(isBrowserEnv)('tests hash service', async () => {
        const utils = new SDKUtilsNamespace({
            logger: new SDKLogger('console'),
            error: new SDKErrorHandler(new SDKLogger('console')),
        })

        const preparedTxHash = (
            await utils.hash.preparedTransaction(pingTx)
        ).toBase64()
        const topologyHash = await utils.hash.topologyTransaction(topologyTx)
        expect(topologyHash).toBe(
            'EiAuQ/LV6dYD1fIWldav2upEt/c9Wc0k3KbACxMMEBA5lw=='
        )
        expect(preparedTxHash).toBe(
            'Bp2sK8iqD+0g0Qh9cgmPf0Kl7XtJs710fySuuzs3LcI='
        )
    })
})

describe('hash.preparedTransaction', () => {
    const { hash } = new SDKUtilsNamespace(ctx)
    const decoded = (base64: string) =>
        PreparedTransaction.fromBinary(base64ToBytes(base64))
    const refusal = (code: TxHashingErrorCode) =>
        expect.objectContaining({
            message: expect.stringContaining(
                `prepared transaction refused: ${code}`
            ),
            context: expect.objectContaining({
                type: 'BadRequest',
                originalError: expect.objectContaining({
                    name: 'TxHashingError',
                    code,
                }),
            }),
        })
    const pingHex =
        '069dac2bc8aa0fed20d1087d72098f7f42a5ed7b49b3bd747f24aebb3b372dc2'

    it('hashes base64 and a message to the expected hex', async () => {
        const fixtures: [name: string, base64: string, hex: string][] = [
            ['pingTx', pingTx, pingHex],
            [
                'bitgoTx',
                bitgoTx,
                'a57e6b4cd42f304dfc2cfe99a73aa118a8afd90fd4043fb179888fc5c1097a83',
            ],
        ]
        for (const [name, base64, hex] of fixtures) {
            const fromBase64 = await hash.preparedTransaction(base64)
            const fromMessage = await hash.preparedTransaction(decoded(base64))
            expect(fromBase64.toHex(), `${name} as base64`).toBe(hex)
            expect(fromMessage.toHex(), `${name} as a message`).toBe(hex)
        }
    })

    it('hashes under V2 through the deprecated preparedTransacation', async () =>
        // oxlint-disable-next-line typescript/no-deprecated -- tests the deprecated API
        expect((await hash.preparedTransacation(pingTx)).toHex()).toBe(pingHex))

    it('rejects duplicate node ids', async () => {
        const prepared = decoded(pingTx)
        const { nodes } = prepared.transaction!
        nodes.push({ ...nodes[0] })

        await expect(hash.preparedTransaction(prepared)).rejects.toThrow(
            refusal('DUPLICATE_NODE_ID')
        )
    })

    it('refuses unknown fields in base64 and in a message', async () => {
        // Field 999 holding the varint 1, appended: protobuf decodes two
        // concatenated messages as one
        const field999 = [0xb8, 0x3e, 0x01]
        const bytes = Uint8Array.from([...base64ToBytes(pingTx), ...field999])
        const inputs = [
            btoa(String.fromCharCode(...bytes)),
            PreparedTransaction.fromBinary(bytes, { readUnknownField: true }),
        ]
        for (const input of inputs) {
            await expect(hash.preparedTransaction(input)).rejects.toThrow(
                refusal('UNKNOWN_FIELD')
            )
        }
    })

    it('throws a BadRequest SDKError with the TxHashingError', async () => {
        const prepared = decoded(pingTx)
        prepared.transaction!.roots = []

        const error = await hash
            .preparedTransaction(prepared)
            .catch((e: unknown) => e)

        expect(error).toBeInstanceOf(SDKError)
        const { context, message } = error as SDKError<TxHashingError>
        expect(context.type).toBe('BadRequest')
        expect(context.originalError).toBeInstanceOf(TxHashingError)
        expect(context.originalError).toMatchObject({
            code: 'MISSING_FIELD',
            path: 'transaction.roots',
        })
        expect(message).toBe(
            `prepared transaction refused: MISSING_FIELD at transaction.roots: ${context.originalError!.message}`
        )
    })

    it('rethrows other errors unchanged', async () => {
        const prepared = decoded(pingTx)
        // Not a uint32, so protobuf-ts throws while encoding the message
        prepared.metadata!.mediatorGroup = 2 ** 40
        const encodingError = await (async () =>
            PreparedTransaction.toBinary(prepared))().catch((e: unknown) => e)

        expect(encodingError).toBeInstanceOf(Error)
        await expect(hash.preparedTransaction(prepared)).rejects.toStrictEqual(
            encodingError
        )
    })

    it('hashes V3 when asked', async () => {
        const converter = await hash.preparedTransaction(
            v3Tx,
            'HASHING_SCHEME_VERSION_V3'
        )
        // The hash the participant returned
        expect(converter.toHex()).toBe(
            'd11d76be5d5ffa63bdc49bc2a54536aafea6aab6ea28c3729d65e5635447e0b1'
        )
    })

    it('applies options.limits', async () => {
        // The ping's argument nests two values deep
        const withMaxValueDepth = (maxValueDepth: number) =>
            hash.preparedTransaction(pingTx, HashingSchemeVersion.V2, {
                limits: { maxValueDepth },
            })

        await expect(withMaxValueDepth(1)).rejects.toThrow(
            refusal('DEPTH_LIMIT_EXCEEDED')
        )
        expect((await withMaxValueDepth(2)).toHex()).toBe(pingHex)
    })

    it('hashes under V2 when scheme and limits are undefined', async () => {
        const converter = await hash.preparedTransaction(pingTx, undefined, {
            limits: undefined,
        })
        expect(converter.toHex()).toBe(pingHex)
    })
})

describe('hash.topologyTransaction', () => {
    const { hash } = new SDKUtilsNamespace(ctx)

    it.each<[string, string[], TxHashingErrorCode]>([
        ['an empty set', [], 'INVALID_VALUE'],
        ['a transaction that is not base64', ['not base64!'], 'DECODE_FAILED'],
    ])('throws a BadRequest SDKError for %s', async (_, input, code) => {
        const error = await hash
            .topologyTransaction(input)
            .catch((e: unknown) => e)

        expect(error).toBeInstanceOf(SDKError)
        const { context, message } = error as SDKError<TxHashingError>
        expect(context.type).toBe('BadRequest')
        expect(context.originalError).toBeInstanceOf(TxHashingError)
        expect(context.originalError).toMatchObject({ code })
        expect(message).toBe(
            `topology transactions refused: ${code}: ${context.originalError!.message}`
        )
    })
})
