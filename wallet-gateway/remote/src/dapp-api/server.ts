// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { Server } from 'http'

import type { AuthAware } from '@canton-network/core-wallet-auth'
import type { Store } from '@canton-network/core-wallet-store'
import cors from 'cors'
import type express from 'express'

import type { ServerConfig } from '../config/Config.ts'
import { jsonRpcHandler } from '../middleware/jsonRpcHandler.ts'
import { dappController, type DappControllerOptions } from './controller.ts'
import type { Methods } from './rpc-gen/index.ts'
import { paramSchemas } from './rpc-gen/schemas.ts'
import type { SseOptions } from './sse-sink.ts'
import { SseStreams } from './sse-streams.ts'

export interface DappApiOptions extends Omit<
    DappControllerOptions,
    'store' | 'origin' | 'context'
> {
    route: string
    app: express.Express
    server: Server
    serverConfig: ServerConfig
    store: Store & AuthAware<Store>
    sse?: SseOptions
}

export const dapp = ({
    route,
    app,
    server,
    serverConfig,
    store,
    logger,
    notificationService,
    sse,
    ...controllerOptions
}: DappApiOptions) => {
    const sseStreams = new SseStreams(notificationService, logger, sse)

    app.use(
        cors({
            origin: serverConfig.allowedOrigins,
        })
    )

    // SSE endpoint for real-time notifications (must be registered before the JSON-RPC route)
    app.get(`${route}/events`, async (req, res) => {
        const context = req.authContext
        if (!context) {
            res.status(401).json({ error: 'Unauthenticated' })
            return
        }

        const newStore = store.withAuthContext(context)
        const session = await newStore.getSession(context.accessToken)

        const sessionId = session?.id

        if (!sessionId) {
            res.status(401).json({ error: 'No session' })
            return
        }

        logger.debug(
            `SSE connected for user: ${context.userId} with session ID: ${sessionId}`
        )

        res.setHeader('Content-Type', 'text/event-stream')
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('Connection', 'keep-alive')
        res.setHeader('X-Accel-Buffering', 'no')
        res.flushHeaders?.()

        // EventSource sends Last-Event-ID itself only on its own retries, so
        // clients that open a new EventSource pass it as a query parameter.
        const lastEventId =
            req.get('Last-Event-ID') ??
            (typeof req.query.lastEventId === 'string'
                ? req.query.lastEventId
                : undefined)

        const detach = sseStreams.attach(
            { sessionId, userId: context.userId },
            res,
            lastEventId
        )

        const cleanup = () => {
            logger.debug('SSE client disconnected')
            detach()
        }

        req.on('close', cleanup)
        req.on('error', cleanup)
    })

    app.use(route, (req, res, next) => {
        const origin: string | null = req.headers.origin ?? null

        jsonRpcHandler<Methods>({
            controller: dappController({
                ...controllerOptions,
                logger,
                notificationService,
                store: store.withAuthContext(req.authContext),
                origin,
                context: req.authContext,
            }),
            logger,
            paramSchemas,
        })(req, res, next)
    })

    return server
}
