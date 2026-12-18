// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { randomBytes, randomUUID } from 'node:crypto'

import {
    type Key,
    PartyMode,
    SigningProvider,
    type Transaction,
} from '@canton-network/core-signing-lib'
import {
    signingScheme,
    toSpkiPublicKey,
    verifySignedTxHash,
} from '@canton-network/core-signing-scheme'
import { configure, reset } from '@logtape/logtape'
import { createLogRecorder } from '@logtape/testing/recorder'
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    test,
    vi,
} from 'vitest'

import {
    FAKE_API_KEY,
    FakeLoopServer,
    ISSUER,
    LINK_URL,
} from './__tests__/fake-loop-server.ts'
import LoopSigningDriver from './index.ts'

const userId = 'auth0|x y+z'
const claims = { sub: userId, iss: ISSUER }
const encodedUser =
    'subject=auth0%7Cx+y%2Bz&issuer=https%3A%2F%2Fidp.example.com%2Fa%26b%3Dc'
const otherIssuer = 'https://other-idp.example.com'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const topologyHash = () =>
    Buffer.concat([Buffer.from([0x12, 0x20]), randomBytes(32)]).toString(
        'base64'
    )
const transactionHash = () => randomBytes(32).toString('base64')
const topologyTx = Buffer.from(
    JSON.stringify([randomBytes(64).toString('base64')])
).toString('base64')
const preparedTx = randomBytes(96).toString('base64')

const forbidden = { error: 'forbidden', error_description: 'Forbidden' }
const keyUnavailable = {
    error: 'key_unavailable',
    error_description: "This key can't sign. Create the wallet again",
}
const unreachable = {
    error: 'unavailable',
    error_description: 'Loop is unreachable',
}
const httpError = (status: number) => ({
    error: `http_${status}`,
    error_description: `Loop API error ${status}`,
})
const issuerMismatch = {
    error: 'issuer_mismatch',
    error_description:
        "This gateway's identity provider doesn't match the one set in Loop",
}

describe('LoopSigningDriver', () => {
    const loop = new FakeLoopServer()
    let driver: LoopSigningDriver

    beforeAll(() => loop.start())
    afterAll(() => loop.stop())
    beforeEach(() => {
        loop.reset()
        driver = new LoopSigningDriver({
            baseUrl: loop.baseUrl,
            apiKey: FAKE_API_KEY,
        })
    })

    const controller = () => driver.controller(claims)

    async function createKey(name = 'alice'): Promise<Key> {
        const key = await controller().createKey({ name })
        if ('error' in key) throw new Error(key.error_description)
        return key
    }

    async function requestSignature(
        key: Key,
        txHash = topologyHash(),
        tx = topologyTx
    ): Promise<Transaction> {
        const result = await controller().signTransaction({
            tx,
            txHash,
            keyIdentifier: { publicKey: key.publicKey },
        })
        if ('error' in result) throw new Error(result.error_description)
        return result
    }

    test('is an external signing driver for Loop', () => {
        expect(driver.partyMode).toBe(PartyMode.EXTERNAL)
        expect(driver.signingProvider).toBe(SigningProvider.LOOP)
        expect(driver.label).toBe('Loop')
        expect(driver.requiredClaims).toEqual(['sub', 'iss'])
    })

    test('strips trailing slashes from the base URL', async () => {
        const slashed = new LoopSigningDriver({
            baseUrl: `${loop.baseUrl}//`,
            apiKey: FAKE_API_KEY,
        })

        expect(await slashed.controller(claims).getKeys()).toEqual({
            keys: [],
        })
        expect(loop.received[0]!.path).toBe('/api/v1/gateway-signer/keys')
    })

    describe('linking', () => {
        const notLinked = {
            status: 'not-linked',
            linkUrl: LINK_URL,
            acceptsCode: true,
        }
        const sent = () => loop.received.map((r) => `${r.method} ${r.path}`)

        beforeEach(() => {
            loop.linkMethod = 'code'
        })

        test('reports whether the gateway user is linked and where to link', async () => {
            expect(await driver.status(claims)).toEqual(notLinked)
            expect(loop.received[0]).toMatchObject({
                method: 'GET',
                path: '/api/v1/gateway-signer/link',
                rawQuery: encodedUser,
            })
            expect(loop.received[0]!.headers.authorization).toBe(
                `Bearer ${FAKE_API_KEY}`
            )

            loop.link(userId)
            expect(await driver.status(claims)).toEqual({ status: 'linked' })
            expect(
                await driver.status({ ...claims, iss: otherIssuer })
            ).toEqual(notLinked)

            loop.revoke(userId)
            expect(await driver.status(claims)).toEqual(notLinked)
        })

        test('says when Loop takes no code', async () => {
            loop.linkMethod = 'oidc'

            expect(await driver.status(claims)).toEqual({
                ...notLinked,
                acceptsCode: false,
            })
            expect(
                await driver.status({ ...claims, iss: otherIssuer })
            ).toEqual(issuerMismatch)
        })

        test('links with a code', async () => {
            loop.issueCode('LOOP-ABCD-2345')

            expect(await driver.connect(claims, ' loop-abcd-2345 ')).toEqual({
                status: 'linked',
                message:
                    'Loop connected (u***@e***.com). Create your wallet again with the name you want.',
            })
            expect(loop.received.at(-1)).toMatchObject({
                method: 'POST',
                path: '/api/v1/gateway-signer/keys',
                body: {
                    subject: userId,
                    issuer: ISSUER,
                    name: 'loop-abcd-2345',
                },
            })
            expect(await driver.status(claims)).toEqual({ status: 'linked' })
            expect(await controller().getKeys()).toEqual({ keys: [] })
            expect((await createKey('alice')).name).toBe('alice')
        })

        test('returns invalid_code for a wrong code', async () => {
            expect(await driver.connect(claims, 'LOOP-WXYZ-2345')).toEqual({
                error: 'invalid_code',
                error_description: 'Unknown or expired Loop code',
            })
            expect(await driver.status(claims)).toEqual(notLinked)
        })

        test('never sends Loop a code it would take for a party name', async () => {
            for (const code of [
                '',
                'alice',
                'ABCD-2345',
                'LOOP-ABCD-1018',
                'LOOP-ABCD-23456',
                'my LOOP-ABCD-2345',
            ]) {
                expect(await driver.connect(claims, code)).toEqual({
                    error: 'invalid_code',
                    error_description: 'A Loop code looks like LOOP-AB2C-DE34',
                })
            }

            loop.linkMethod = 'oidc'
            expect(await driver.connect(claims, 'LOOP-ABCD-2345')).toEqual({
                error: 'not_allowed',
                error_description: 'Not supported by Loop',
            })
            expect(new Set(sent())).toEqual(
                new Set(['GET /api/v1/gateway-signer/link'])
            )
        })

        test('needs no code for a user who is linked already', async () => {
            loop.link(userId)

            expect(await driver.connect(claims, 'LOOP-ABCD-2345')).toEqual({
                status: 'linked',
            })
            expect(sent()).toEqual(['GET /api/v1/gateway-signer/link'])
        })

        test('sends a user who has used all their keys back to Loop for more', async () => {
            const moreKeys = { ...notLinked, acceptsCode: false }
            loop.link(userId, 1)
            await createKey('alice')

            expect(await driver.status(claims)).toEqual(moreKeys)
            expect(await controller().createKey({ name: 'bob' })).toEqual({
                error: 'key_approval_required',
                error_description: `Open Loop to approve more keys: ${LINK_URL}`,
            })

            loop.received.length = 0
            expect(await driver.connect(claims, 'LOOP-ABCD-2345')).toEqual(
                moreKeys
            )
            expect(sent()).toEqual(['GET /api/v1/gateway-signer/link'])

            loop.grantKeys(userId)
            expect(await driver.status(claims)).toEqual({ status: 'linked' })
            expect((await createKey('bob')).name).toBe('bob')
        })

        test('passes errors from Loop through', async () => {
            loop.enabled = false
            const unavailable = {
                error: 'unavailable',
                error_description: 'Loop signing is unavailable',
            }

            expect(await driver.status(claims)).toEqual(unavailable)
            expect(await driver.connect(claims, 'LOOP-ABCD-2345')).toEqual(
                unavailable
            )
        })
    })

    describe('keys', () => {
        test('creates a key for the gateway user and returns it again for the same name', async () => {
            loop.link(userId)

            const key = await createKey('alice')

            expect(key).toEqual({
                id: expect.any(String),
                name: 'alice',
                publicKey: expect.any(String),
            })
            expect(Buffer.from(key.publicKey, 'base64')).toHaveLength(32)
            const [request] = loop.received
            expect(request).toMatchObject({
                method: 'POST',
                path: '/api/v1/gateway-signer/keys',
                rawQuery: '',
            })
            expect(request!.body).toEqual({
                subject: userId,
                issuer: ISSUER,
                name: 'alice',
            })
            expect(request!.headers.authorization).toBe(
                `Bearer ${FAKE_API_KEY}`
            )
            expect(request!.headers['content-type']).toBe('application/json')
            expect(await createKey('alice')).toEqual(key)
        })

        test('lists the keys of the gateway user', async () => {
            loop.link(userId)
            const alice = await createKey('alice')
            const bob = await createKey('bob')
            loop.received.length = 0

            expect(await controller().getKeys()).toEqual({
                keys: [alice, bob],
            })
            expect(loop.received[0]).toMatchObject({
                method: 'GET',
                path: '/api/v1/gateway-signer/keys',
                rawQuery: encodedUser,
            })
            expect(loop.received[0]!.headers.authorization).toBe(
                `Bearer ${FAKE_API_KEY}`
            )
        })

        test('returns no keys for a user without a link', async () => {
            expect(await controller().getKeys()).toEqual({ keys: [] })
        })

        test('passes key errors from Loop through', async () => {
            expect(await controller().createKey({ name: 'alice' })).toEqual({
                error: 'link_required',
                error_description: `Connect Loop first: ${LINK_URL}`,
            })

            loop.link(userId, 1)
            await createKey('alice')
            expect(await controller().createKey({ name: 'bob' })).toEqual({
                error: 'key_approval_required',
                error_description: `Open Loop to approve more keys: ${LINK_URL}`,
            })
            expect(await controller().createKey({ name: 'a::b' })).toEqual({
                error: 'invalid_request',
                error_description: 'Invalid party name',
            })

            loop.revoke(userId)
            expect(await controller().createKey({ name: 'alice' })).toEqual({
                error: 'link_revoked',
                error_description: `Loop link was revoked. Connect again: ${LINK_URL}`,
            })
            expect(
                await driver
                    .controller({ ...claims, iss: otherIssuer })
                    .createKey({ name: 'alice' })
            ).toEqual(issuerMismatch)
        })

        test('keeps users with the same sub and different issuers apart', async () => {
            loop.linkMethod = 'code'
            loop.link(userId)
            loop.link(userId, 3, otherIssuer)
            const other = driver.controller({ ...claims, iss: otherIssuer })

            const key = await createKey('alice')
            const otherKey = (await other.createKey({ name: 'alice' })) as Key

            expect(otherKey.publicKey).not.toBe(key.publicKey)
            expect(await controller().getKeys()).toEqual({ keys: [key] })
            expect(await other.getKeys()).toEqual({ keys: [otherKey] })
            const { txId } = await requestSignature(key)
            expect(await other.getTransaction({ txId })).toEqual(forbidden)
            expect(
                await other.signTransaction({
                    tx: topologyTx,
                    txHash: topologyHash(),
                    keyIdentifier: { publicKey: key.publicKey },
                })
            ).toEqual(forbidden)
        })
    })

    describe('signing', () => {
        test('signs a topology request and hands over the signature', async () => {
            loop.link(userId)
            const key = await createKey()
            const txHash = topologyHash()

            const created = await controller().signTransaction({
                tx: topologyTx,
                txHash,
                keyIdentifier: { id: key.id, publicKey: key.publicKey },
                internalTxId: 'internal-id',
            })

            expect(created).toEqual({
                txId: expect.stringMatching(UUID),
                status: 'pending',
            })
            expect(loop.received.at(-1)).toMatchObject({
                method: 'POST',
                path: '/api/v1/gateway-signer/requests',
            })
            expect(loop.received.at(-1)!.body).toEqual({
                subject: userId,
                issuer: ISSUER,
                public_key: key.publicKey,
                tx: topologyTx,
                tx_hash: txHash,
            })

            const { txId } = created as Transaction
            expect(await controller().getTransaction({ txId })).toEqual({
                txId,
                status: 'pending',
                publicKey: key.publicKey,
            })

            loop.approve(txId)
            const signed = await controller().getTransaction({ txId })

            expect(signed).toEqual({
                txId,
                status: 'signed',
                publicKey: key.publicKey,
                signature: expect.any(String),
            })
            const { signature } = signed as Transaction
            expect(verifySignedTxHash(txHash, key.publicKey, signature!)).toBe(
                true
            )
            expect(loop.received.at(-1)).toMatchObject({
                method: 'GET',
                path: `/api/v1/gateway-signer/requests/${txId}`,
                rawQuery: encodedUser,
            })
        })

        test('sends Loop the raw key when the gateway has it as SPKI', async () => {
            loop.link(userId)
            const key = await createKey()
            const spkiPublicKey = toSpkiPublicKey(key.publicKey)
            const txHash = topologyHash()

            const { txId } = await requestSignature(
                { ...key, publicKey: spkiPublicKey },
                txHash
            )

            expect(loop.received.at(-1)!.body).toEqual({
                subject: userId,
                issuer: ISSUER,
                public_key: key.publicKey,
                tx: topologyTx,
                tx_hash: txHash,
            })
            loop.approve(txId)
            const signed = await controller().getTransaction({ txId })
            expect(signed).toMatchObject({
                status: 'signed',
                publicKey: key.publicKey,
            })
            expect(
                verifySignedTxHash(
                    txHash,
                    spkiPublicKey,
                    (signed as Transaction).signature!
                )
            ).toBe(true)
        })

        test('signs a transaction only after the party was delivered', async () => {
            loop.link(userId)
            const key = await createKey()
            const txHash = transactionHash()
            const params = {
                tx: preparedTx,
                txHash,
                keyIdentifier: { publicKey: key.publicKey },
            }

            expect(await controller().signTransaction(params)).toEqual(
                keyUnavailable
            )

            const topology = await requestSignature(key)
            loop.approve(topology.txId)
            await controller().getTransaction({ txId: topology.txId })

            const created = await controller().signTransaction(params)
            expect(created).toEqual({
                txId: expect.any(String),
                status: 'pending',
            })
            const { txId } = created as Transaction
            loop.approve(txId)
            const signed = await controller().getTransaction({ txId })
            expect(signed).toMatchObject({ txId, status: 'signed' })
            expect(
                verifySignedTxHash(
                    txHash,
                    key.publicKey,
                    (signed as Transaction).signature!
                )
            ).toBe(true)
        })

        test('reports a signed request without its signature as pending', async () => {
            loop.link(userId)
            const key = await createKey()
            const txHash = topologyHash()
            const { txId } = await requestSignature(key, txHash)
            loop.approve(txId)

            expect(await requestSignature(key, txHash)).toEqual({
                txId,
                status: 'pending',
            })

            loop.replyOnce(
                200,
                JSON.stringify({
                    tx_id: txId,
                    status: 'signed',
                    public_key: key.publicKey,
                })
            )
            expect(await controller().getTransaction({ txId })).toEqual({
                txId,
                status: 'pending',
                publicKey: key.publicKey,
            })

            expect(await controller().getTransaction({ txId })).toMatchObject({
                txId,
                status: 'signed',
                signature: expect.any(String),
            })
        })

        test('passes rejected and failed through', async () => {
            loop.link(userId)
            const key = await createKey()
            const rejected = await requestSignature(key)
            const failed = await requestSignature(key)
            loop.setStatus(rejected.txId, 'rejected')
            loop.setStatus(failed.txId, 'failed')

            for (const [{ txId }, status] of [
                [rejected, 'rejected'],
                [failed, 'failed'],
            ] as const) {
                expect(await controller().getTransaction({ txId })).toEqual({
                    txId,
                    status,
                    publicKey: key.publicKey,
                })
            }
        })

        test('gets a new key once no topology request of the old one is open', async () => {
            loop.link(userId)
            const alice = await createKey('alice')
            const first = await requestSignature(alice)
            const second = await requestSignature(alice)

            loop.setStatus(first.txId, 'rejected')
            expect((await createKey('alice')).id).toBe(alice.id)

            loop.setStatus(second.txId, 'failed')
            expect(
                await controller().signTransaction({
                    tx: topologyTx,
                    txHash: topologyHash(),
                    keyIdentifier: { publicKey: alice.publicKey },
                })
            ).toEqual(keyUnavailable)
            expect((await createKey('alice')).id).not.toBe(alice.id)

            const bob = await createKey('bob')
            const signed = await requestSignature(bob)
            const rejected = await requestSignature(bob)
            loop.approve(signed.txId)
            loop.setStatus(rejected.txId, 'rejected')
            expect((await createKey('bob')).id).toBe(bob.id)
        })

        test('fails a request once the link is revoked', async () => {
            loop.link(userId)
            const key = await createKey()
            const { txId } = await requestSignature(key)
            loop.approve(txId)
            loop.revoke(userId)

            expect(await controller().getTransaction({ txId })).toEqual({
                txId,
                status: 'failed',
                publicKey: key.publicKey,
            })
            expect(
                await controller().signTransaction({
                    tx: topologyTx,
                    txHash: topologyHash(),
                    keyIdentifier: { publicKey: key.publicKey },
                })
            ).toEqual({
                error: 'link_revoked',
                error_description: `Loop link was revoked. Connect again: ${LINK_URL}`,
            })
        })

        test('passes request errors from Loop through', async () => {
            loop.link(userId)
            const key = await createKey()
            const { txId } = await requestSignature(key)
            loop.link('other-user')
            const other = driver.controller({ ...claims, sub: 'other-user' })

            expect(await other.getTransaction({ txId })).toEqual(forbidden)
            expect(
                await other.signTransaction({
                    tx: topologyTx,
                    txHash: topologyHash(),
                    keyIdentifier: { publicKey: key.publicKey },
                })
            ).toEqual(forbidden)
            expect(
                await controller().getTransaction({ txId: randomUUID() })
            ).toEqual(forbidden)
            expect(
                await controller().getTransaction({ txId: 'not-a-uuid' })
            ).toEqual({
                error: 'invalid_request',
                error_description: 'Invalid request',
            })
            expect(
                await controller().signTransaction({
                    tx: topologyTx,
                    txHash: 'not-a-hash',
                    keyIdentifier: { publicKey: key.publicKey },
                })
            ).toEqual({
                error: 'invalid_request',
                error_description: 'Invalid request',
            })

            loop.disableKey(key.publicKey)
            expect(
                await controller().signTransaction({
                    tx: topologyTx,
                    txHash: topologyHash(),
                    keyIdentifier: { publicKey: key.publicKey },
                })
            ).toEqual(keyUnavailable)
        })

        test('rejects a request without a public key before calling Loop', async () => {
            expect(
                await controller().signTransaction({
                    tx: preparedTx,
                    txHash: transactionHash(),
                    keyIdentifier: { id: 'key-id' },
                })
            ).toEqual({
                error: 'invalid_request',
                error_description: 'Missing public key',
            })
            expect(loop.received).toHaveLength(0)
        })

        test('rejects a key that is not Ed25519 before calling Loop', async () => {
            const { publicKey: mlDsaPublicKey } =
                await signingScheme('ml-dsa-65').createKeyPair()

            for (const [publicKey, error_description] of [
                ['not-a-key', 'Invalid Base64 value'],
                [
                    mlDsaPublicKey,
                    'Not a supported Ed25519 public key (1974 bytes)',
                ],
            ]) {
                expect(
                    await controller().signTransaction({
                        tx: preparedTx,
                        txHash: transactionHash(),
                        keyIdentifier: { publicKey },
                    })
                ).toEqual({ error: 'invalid_request', error_description })
            }
            expect(loop.received).toHaveLength(0)
        })
    })

    describe('errors', () => {
        const recorder = createLogRecorder()
        const logged = () =>
            recorder.records.map((r) => [r.level, r.properties])

        beforeEach(() =>
            configure({
                sinks: { recorder: recorder.sink },
                loggers: [
                    {
                        category: ['core'],
                        lowestLevel: 'debug',
                        sinks: ['recorder'],
                    },
                    { category: ['logtape', 'meta'], sinks: [] },
                ],
            })
        )
        afterEach(async () => {
            recorder.clear()
            await reset()
        })

        test('does not call Loop for methods it does not offer', async () => {
            const notAllowed = {
                error: 'not_allowed',
                error_description: 'Not supported by Loop',
            }

            expect(
                await controller().signMessage({
                    message: 'hello',
                    keyIdentifier: { publicKey: 'public-key' },
                })
            ).toEqual(notAllowed)
            expect(
                await controller().getTransactions({ txIds: ['tx'] })
            ).toEqual(notAllowed)
            expect(await controller().getConfiguration()).toEqual(notAllowed)
            expect(
                await controller().setConfiguration({ BaseURL: 'http://x' })
            ).toEqual(notAllowed)
            expect(
                await controller().subscribeTransactions({ txIds: ['tx'] })
            ).toEqual({})
            expect(loop.received).toHaveLength(0)
        })

        test('passes 503 through when Loop signing is off', async () => {
            loop.enabled = false

            expect(await controller().getKeys()).toEqual({
                error: 'unavailable',
                error_description: 'Loop signing is unavailable',
            })
        })

        test('passes unauthorized and rate limits through', async () => {
            const wrongKey = new LoopSigningDriver({
                baseUrl: loop.baseUrl,
                apiKey: 'loop_gw_wrong',
            })
            expect(await wrongKey.controller(claims).getKeys()).toEqual({
                error: 'unauthorized',
                error_description: 'Unauthorized',
            })

            loop.rateLimited = true
            expect(await controller().getKeys()).toEqual({
                error: 'rate_limited',
                error_description: 'Too many requests',
            })
            expect(logged()).toEqual([
                [
                    'error',
                    {
                        endpoint: 'GET /api/v1/gateway-signer/keys',
                        status: 401,
                        error: 'unauthorized',
                    },
                ],
                [
                    'error',
                    {
                        endpoint: 'GET /api/v1/gateway-signer/keys',
                        status: 429,
                        error: 'rate_limited',
                    },
                ],
            ])
        })

        test('logs a wrong code as an error but not one that worked', async () => {
            loop.linkMethod = 'code'
            loop.issueCode('LOOP-ABCD-2345')

            await driver.connect(claims, 'LOOP-WXYZ-2345')
            await driver.connect(claims, 'LOOP-ABCD-2345')

            expect(logged()).toEqual([
                [
                    'error',
                    {
                        endpoint: 'POST /api/v1/gateway-signer/keys',
                        status: 409,
                        error: 'invalid_code',
                    },
                ],
            ])
        })

        test('maps error responses without a Loop error body to http_<status>', async () => {
            loop.replyOnce(502, '<html>Bad Gateway</html>', {
                'Content-Type': 'text/html',
            })
            expect(await controller().getKeys()).toEqual(httpError(502))

            loop.replyOnce(500, JSON.stringify({ message: 'boom' }))
            expect(await controller().getKeys()).toEqual(httpError(500))

            loop.replyOnce(404, '')
            expect(await controller().getKeys()).toEqual(httpError(404))

            loop.replyOnce(409, JSON.stringify({ error: 'key_unavailable' }))
            expect(await controller().getKeys()).toEqual({
                error: 'key_unavailable',
                error_description: 'Loop API error 409',
            })
        })

        test('reports redirects as http_<status> without following them', async () => {
            loop.link(userId)
            await createKey()
            const location = `${loop.baseUrl}/api/v1/gateway-signer/keys?${encodedUser}`

            loop.replyOnce(307, '', { Location: location })
            expect(await controller().getKeys()).toEqual(httpError(307))

            loop.replyOnce(302, '', { Location: location })
            expect(await controller().createKey({ name: 'alice' })).toEqual(
                httpError(302)
            )
            expect(loop.received).toHaveLength(3)
        })

        test('maps unexpected success bodies to http_<status>', async () => {
            loop.replyOnce(200, '<!doctype html><title>Loop</title>', {
                'Content-Type': 'text/html',
            })
            expect(await controller().getKeys()).toEqual(httpError(200))

            loop.replyOnce(
                200,
                JSON.stringify({ keys: [{ id: 'key-id', name: 'alice' }] })
            )
            expect(await controller().getKeys()).toEqual(httpError(200))

            const link = {
                linked: false,
                link_url: LINK_URL,
                accepts_code: false,
                key_available: false,
            }
            loop.replyOnce(200, JSON.stringify(link))
            expect(await driver.status(claims)).toEqual({
                status: 'not-linked',
                linkUrl: LINK_URL,
                acceptsCode: false,
            })
            for (const body of [
                { ...link, link_url: 'javascript:alert(1)' },
                { ...link, linked: 'false' },
                { ...link, accepts_code: 'false' },
                { ...link, key_available: 'false' },
                { linked: true, link_url: LINK_URL, accepts_code: false },
            ]) {
                loop.replyOnce(200, JSON.stringify(body))
                expect(await driver.status(claims)).toEqual(httpError(200))
            }

            loop.replyOnce(201, JSON.stringify({ tx_id: 'tx', status: 'done' }))
            expect(
                await controller().getTransaction({ txId: randomUUID() })
            ).toEqual(httpError(201))

            loop.replyOnce(
                200,
                JSON.stringify({ tx_id: 'tx', status: 'signed', signature: 5 })
            )
            expect(
                await controller().getTransaction({ txId: randomUUID() })
            ).toEqual(httpError(200))
        })

        test('maps network errors and timeouts to unavailable', async () => {
            const closed = new FakeLoopServer()
            await closed.start()
            const closedUrl = closed.baseUrl
            await closed.stop()
            const offline = new LoopSigningDriver({
                baseUrl: closedUrl,
                apiKey: FAKE_API_KEY,
            })
            expect(await offline.controller(claims).getKeys()).toEqual(
                unreachable
            )

            loop.hangOnce()
            const slow = new LoopSigningDriver({
                baseUrl: loop.baseUrl,
                apiKey: FAKE_API_KEY,
                timeoutMs: 100,
            })
            expect(await slow.controller(claims).getKeys()).toEqual(unreachable)
            expect(loop.received).toHaveLength(1)
            expect(logged()).toEqual([
                [
                    'error',
                    {
                        endpoint: 'GET /api/v1/gateway-signer/keys',
                        reason: 'ECONNREFUSED',
                    },
                ],
                [
                    'error',
                    {
                        endpoint: 'GET /api/v1/gateway-signer/keys',
                        reason: 'TimeoutError',
                    },
                ],
            ])
        })

        test('times out after 10 seconds by default', async () => {
            const timeout = vi.spyOn(AbortSignal, 'timeout')
            try {
                await controller().getKeys()
                expect(timeout).toHaveBeenCalledWith(10000)
            } finally {
                timeout.mockRestore()
            }
        })
    })
})
