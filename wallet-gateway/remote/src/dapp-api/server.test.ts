// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { createServer } from 'http'

import { NotificationService } from '@canton-network/core-wallet-services'
import { StoreInternal } from '@canton-network/core-wallet-store-inmemory'
import { getLogger } from '@logtape/logtape'
import cors from 'cors'
import express from 'express'
import { pino } from 'pino'
import { sink } from 'pino-test'
import request from 'supertest'
import { expect, test, vi } from 'vitest'

import { ConfigUtils, deriveUrls } from '../config/ConfigUtils.ts'
import { dapp } from './server.ts'

const configPath = '../test/config.json'
const config = ConfigUtils.loadConfigFile(configPath).config

const store = new StoreInternal(
    { idps: config.idps, networks: config.networks },
    getLogger('mock')
)

const notificationService = new NotificationService()

test('call connect rpc', async () => {
    const app = express()
    app.use(cors())
    app.use(express.json())
    const server = createServer(app)
    const { dappApiUrl, publicUrl } = deriveUrls(config)
    const response = await request(
        dapp({
            route: '/api/v0/dapp',
            app,
            logger: pino(sink()),
            server,
            kernelInfo: config.kernel,
            dappUrl: dappApiUrl,
            userUrl: publicUrl,
            serverConfig: config.server,
            notificationService,
            store,
            deps: { signingDrivers: {} },
            hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V3',
        })
    )
        .post('/api/v0/dapp')
        .send({ jsonrpc: '2.0', id: 0, method: 'connect', params: [] })
        .set('Accept', 'application/json')

    expect(response.statusCode).toBe(200)
    expect(response.body).toEqual({
        id: 0,
        jsonrpc: '2.0',
        result: {
            isConnected: false,
            isNetworkConnected: false,
            networkReason: 'Unauthenticated',
            userUrl: 'http://localhost:3030/login/',
        },
    })
})

test('streams session & user notifications over SSE until logout', async () => {
    const context = { userId: 'sse-user', accessToken: 'sse-token' }
    await store.withAuthContext(context).setSession({
        id: 'sse-session',
        origin: 'http://localhost:8080',
        network: 'network',
        accessToken: context.accessToken,
    })
    const service = new NotificationService()

    const app = express()
    app.use((req, _res, next) => {
        req.authContext = context
        next()
    })
    const server = createServer(app)
    const { dappApiUrl, publicUrl } = deriveUrls(config)
    dapp({
        route: '/api/v0/dapp',
        app,
        logger: pino(sink()),
        server,
        kernelInfo: config.kernel,
        dappUrl: dappApiUrl,
        userUrl: publicUrl,
        serverConfig: config.server,
        notificationService: service,
        store,
        deps: { signingDrivers: {} },
        hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V3',
    })

    const sessionNotifier = service.getNotifier('sse-session')
    const userNotifier = service.getNotifier('sse-user')

    // supertest only fires the request once awaited/then-ed
    const response = request(app)
        .get('/api/v0/dapp/events')
        .then((res) => res)

    // `emit` returns true once the SSE client has subscribed
    await vi.waitFor(() =>
        expect(sessionNotifier.emit('connected', { c: 1 })).toBe(true)
    )
    sessionNotifier.emit('txChanged', { status: 'pending' })
    userNotifier.emit('accountsChanged', [{ partyId: 'p' }])
    service.getNotifier('other-session').emit('txChanged', { other: true })
    sessionNotifier.emit('logout')

    const res = await response
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('text/event-stream')
    expect(res.text).toBe(
        'id: 1\nevent: connected\ndata: [{"c":1}]\n\n' +
            'id: 2\nevent: txChanged\ndata: [{"status":"pending"}]\n\n' +
            'id: 3\nevent: accountsChanged\ndata: [[{"partyId":"p"}]]\n\n' +
            'event: sessionEnded\ndata: []\n\n'
    )

    // subscription was torn down on logout
    expect(sessionNotifier.emit('txChanged', {})).toBe(false)
    expect(userNotifier.emit('accountsChanged', [])).toBe(false)
})

test.each([
    ['the Last-Event-ID header', { 'Last-Event-ID': '1' }, ''],
    ['the lastEventId query parameter', {}, '?lastEventId=1'],
])('replays missed SSE events after %s', async (_, headers, query) => {
    const context = { userId: 'replay-user', accessToken: 'replay-token' }
    await store.withAuthContext(context).setSession({
        id: 'replay-session',
        origin: 'http://localhost:8080',
        network: 'network',
        accessToken: context.accessToken,
    })
    const service = new NotificationService()

    const app = express()
    app.use((req, _res, next) => {
        req.authContext = context
        next()
    })
    const server = createServer(app)
    const { dappApiUrl, publicUrl } = deriveUrls(config)
    dapp({
        route: '/api/v0/dapp',
        app,
        logger: pino(sink()),
        server,
        kernelInfo: config.kernel,
        dappUrl: dappApiUrl,
        userUrl: publicUrl,
        serverConfig: config.server,
        notificationService: service,
        store,
        deps: { signingDrivers: {} },
        hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V3',
    })
    const notifier = service.getNotifier('replay-session')

    // first stream sees event 1, then the client drops
    const first = request(app).get('/api/v0/dapp/events')
    first.then(
        () => {},
        () => {}
    )
    await vi.waitFor(() =>
        expect(notifier.emit('txChanged', { n: 1 })).toBe(true)
    )
    first.abort()
    notifier.emit('txChanged', { n: 2 })

    const second = request(app)
        .get(`/api/v0/dapp/events${query}`)
        .set(headers)
        .then((res) => res)
    // the subscription outlives the first stream, so wait for the second one
    // to be attached before ending the session
    await new Promise((resolve) => setTimeout(resolve, 50))
    notifier.emit('logout')

    const res = await second
    expect(res.text).toBe(
        'id: 2\nevent: txChanged\ndata: [{"n":2}]\n\n' +
            'event: sessionEnded\ndata: []\n\n'
    )
})

test('writes heartbeat comments on idle SSE streams', async () => {
    const context = { userId: 'ping-user', accessToken: 'ping-token' }
    await store.withAuthContext(context).setSession({
        id: 'ping-session',
        origin: 'http://localhost:8080',
        network: 'network',
        accessToken: context.accessToken,
    })
    const service = new NotificationService()

    const app = express()
    app.use((req, _res, next) => {
        req.authContext = context
        next()
    })
    const server = createServer(app)
    const { dappApiUrl, publicUrl } = deriveUrls(config)
    dapp({
        route: '/api/v0/dapp',
        app,
        logger: pino(sink()),
        server,
        kernelInfo: config.kernel,
        dappUrl: dappApiUrl,
        userUrl: publicUrl,
        serverConfig: config.server,
        notificationService: service,
        store,
        deps: { signingDrivers: {} },
        hashingSchemeVersion: 'HASHING_SCHEME_VERSION_V3',
        sse: { heartbeatMs: 10 },
    })
    const notifier = service.getNotifier('ping-session')

    const response = request(app)
        .get('/api/v0/dapp/events')
        .then((res) => res)
    await vi.waitFor(() => expect(notifier.emit('statusChanged')).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 50))
    notifier.emit('logout')

    const res = await response
    expect(res.text).toContain(': ping\n\n')
    expect(res.text.replaceAll(': ping\n\n', '')).toBe(
        'id: 1\nevent: statusChanged\ndata: []\n\n' +
            'event: sessionEnded\ndata: []\n\n'
    )
})
