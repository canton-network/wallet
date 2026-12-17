// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { existsSync } from 'fs'

import { defaultDescriberRegistry } from '@canton-network/core-clear-signing'
import {
    StoreSql as SigningStoreSql,
    bootstrap as signingBootstrap,
    connection as signingConnection,
    migrator as signingMigrator,
} from '@canton-network/core-signing-store-sql'
import {
    type HASHING_SCHEME_VERSION,
    NotificationService,
    SigningWorker,
} from '@canton-network/core-wallet-services'
import {
    StoreSql,
    bootstrap,
    upsertIdpsAndNetworks,
    connection,
    migrator,
} from '@canton-network/core-wallet-store-sql'
import express from 'express'
import { sql } from 'kysely'
import type { Logger } from 'pino'

import { jwtAuthService } from './auth/jwt-auth-service.ts'
import type { Config } from './config/Config.ts'
import { ConfigUtils } from './config/ConfigUtils.ts'
import { configManagedIds, deriveUrls } from './config/ConfigUtils.ts'
import { dapp } from './dapp-api/server.ts'
import { InMemoryDescriptorService } from './descriptors/descriptor-service.ts'
import type { CliOptions } from './index.ts'
import { apiKeyAuth } from './middleware/apiKeyAuth.ts'
import { errorHandler } from './middleware/errorHandler.ts'
import { jwtAuth } from './middleware/jwtAuth.ts'
import {
    authenticatedRateLimiter,
    preAuthIpRateLimiter,
    rateLimiter,
} from './middleware/rateLimit.ts'
import { securityHeaders } from './middleware/securityHeaders.ts'
import { sessionHandler } from './middleware/sessionHandler.ts'
import { ServerNotices } from './notices/server-notices.ts'
import { ServerStatusService } from './notices/server-status-service.ts'
import { registerSigningProviders } from './signing-providers-registration.ts'
import { createServiceAccountRunContextResolver } from './signing/service-account-session.ts'
import { user } from './user-api/server.ts'
import { GATEWAY_VERSION } from './version.ts'
import { web } from './web/server.ts'

let isReady = false
let signingWorker: SigningWorker | undefined

async function initializeDatabase(
    config: Config,
    logger: Logger
): Promise<StoreSql> {
    logger.info('Checking for database migrations...')

    let exists = true
    if (config.store.connection.type === 'sqlite') {
        exists = existsSync(config.store.connection.database)
    }

    if (config.store.connection.type === 'postgres') {
        const db = connection({
            ...config.store,
            connection: { ...config.store.connection, database: 'postgres' },
        })
        const result = await sql
            .raw<{
                '?column?': number
            }>(
                `select 1 from pg_database where datname='${config.store.connection.database}';`
            )
            .execute(db)
        const databaseExist = result.rows.length > 0
        if (!databaseExist) {
            // Ignore error because postgres does not support `create database if nor exists` clause
            await sql
                .raw(`create database ${config.store.connection.database};`)
                .execute(db)
                .catch(() => {})
            exists = false
        } else {
            const appDb = connection(config.store)
            try {
                const idpsTable = await sql
                    .raw<{
                        exists: boolean
                    }>(
                        `select exists(select 1 from information_schema.tables where table_schema='public' and table_name='idps') as exists;`
                    )
                    .execute(appDb)
                const networksTable = await sql
                    .raw<{
                        exists: boolean
                    }>(
                        `select exists(select 1 from information_schema.tables where table_schema='public' and table_name='networks') as exists;`
                    )
                    .execute(appDb)

                const idpsExists = Boolean(idpsTable.rows[0]?.exists)
                const networksExists = Boolean(networksTable.rows[0]?.exists)

                let idpsHasRows = false
                let networksHasRows = false

                if (idpsExists) {
                    const idpsCount = await sql
                        .raw<{
                            rowCount: number | string
                        }>(`select count(*) as "rowCount" from idps;`)
                        .execute(appDb)
                    idpsHasRows = Number(idpsCount.rows[0]?.rowCount ?? 0) > 0
                }

                if (networksExists) {
                    const networksCount = await sql
                        .raw<{
                            rowCount: number | string
                        }>(`select count(*) as "rowCount" from networks;`)
                        .execute(appDb)
                    networksHasRows =
                        Number(networksCount.rows[0]?.rowCount ?? 0) > 0
                }

                // Like the db bootstrap command, only bootstrap if both are
                // empty. Bootstrap fails for existing rows, and the admin may
                // have removed all networks at runtime.
                if (
                    !idpsExists ||
                    !networksExists ||
                    (!idpsHasRows && !networksHasRows)
                ) {
                    logger.warn(
                        'Database exists but required tables are missing or empty. Attempting to bootstrap...'
                    )
                    exists = false
                }
            } finally {
                await appDb.destroy()
            }
        }
        await db.destroy()
    }

    const db = connection(config.store)
    const umzug = migrator(db)
    const pending = await umzug.pending()

    if (pending.length > 0) {
        logger.info(
            { pendingMigrations: pending.map((m) => m.name) },
            'Applying database migrations...'
        )
        await umzug.up()
        logger.info('Database migrations applied successfully.')
    } else {
        logger.info('No pending database migrations found.')
    }

    // bootstrap database from config file if it did not exist before
    if (!exists) {
        logger.info('Bootstrapping database from config...')
        await bootstrap(db, config.bootstrap)
    }

    // idps and networks managed by the config file are applied on every start
    if (config.idps.length > 0 || config.networks.length > 0) {
        logger.info(
            {
                idps: config.idps.map((idp) => idp.id),
                networks: config.networks.map((network) => network.id),
            },
            'Applying identity providers and networks from config...'
        )
        await upsertIdpsAndNetworks(db, {
            idps: config.idps,
            networks: config.networks,
        })
    }

    return new StoreSql(db)
}

async function initializeSigningDatabase(
    signingStoreConfig: NonNullable<Config['signingStore']>,
    logger: Logger
): Promise<SigningStoreSql> {
    logger.info('Checking for signing database migrations...')

    let exists = true
    if (signingStoreConfig.connection.type === 'sqlite') {
        exists = existsSync(signingStoreConfig.connection.database)
    }

    if (signingStoreConfig.connection.type === 'postgres') {
        const db = signingConnection({
            ...signingStoreConfig,
            connection: {
                ...signingStoreConfig.connection,
                database: 'postgres',
            },
        })
        const result = await sql
            .raw<{
                '?column?': number
            }>(
                `select 1 from pg_database where datname='${signingStoreConfig.connection.database}';`
            )
            .execute(db)
        const databaseExist = result.rows.length > 0
        if (!databaseExist) {
            // Ignore error because postgres does not support `create database if nor exists` clause
            await sql
                .raw(
                    `create database ${signingStoreConfig.connection.database};`
                )
                .execute(db)
                .catch(() => {})
            exists = false
        }
        await db.destroy()
    }

    const db = signingConnection(signingStoreConfig)
    const umzug = signingMigrator(db)
    const pending = await umzug.pending()

    if (pending.length > 0) {
        logger.info(
            { pendingMigrations: pending.map((m) => m.name) },
            'Applying database migrations...'
        )
        await umzug.up()
        logger.info('Database migrations applied successfully.')
    } else {
        logger.info('No pending database migrations found.')
    }

    // bootstrap database from config file if it did not exist before
    if (!exists) {
        logger.info('Bootstrapping signing database from config...')
        await signingBootstrap(db)
    }

    return new SigningStoreSql(db)
}

export async function initialize(opts: CliOptions, logger: Logger) {
    const serverNotices = new ServerNotices(
        logger.child({ component: 'server-notices' })
    )
    const { config, warnings } = ConfigUtils.loadConfigFile(opts.config)
    warnings.forEach((warning) => serverNotices.report(warning))

    // Use CLI port override or config port
    const port = opts.port ? Number(opts.port) : config.server.port
    const { serviceUrl, publicUrl, dappApiUrl, userApiUrl } = deriveUrls(
        config,
        port
    )

    const app = express()
    app.set('trust proxy', config.server.trustProxy)
    app.use(securityHeaders())

    const server = app.listen(port, () => {
        logger.info(`Remote Wallet Gateway starting on ${serviceUrl})`)
    })
    app.use(express.json({ limit: config.server.requestSizeLimit }))

    const preAuthRateLimit = preAuthIpRateLimiter(
        config.server.requestRateLimit
    )
    const postAuthRateLimit = authenticatedRateLimiter(
        config.server.requestRateLimit
    )
    const healthCheckRateLimit = rateLimiter(1000) // Allow more requests for health checks

    app.use('/healthz', healthCheckRateLimit, (_req, res) =>
        res.status(200).send('OK')
    )
    app.use('/readyz', healthCheckRateLimit, (_req, res) => {
        if (isReady) {
            res.status(200).send('OK')
        } else {
            res.status(503).send('UNAVAILABLE')
        }
    })

    const notificationService = new NotificationService()
    const serverStatusService = new ServerStatusService(serverNotices)

    const store = await initializeDatabase(config, logger)
    const signingStore = config.signingStore
        ? await initializeSigningDatabase(config.signingStore, logger)
        : undefined
    const authService = jwtAuthService(store, logger)

    const drivers = registerSigningProviders(
        config.signingProviders,
        signingStore,
        logger,
        serverNotices
    )

    const allowedPaths = {
        [config.server.dappPath]: ['*'],
        [config.server.userPath]: [
            'addSession',
            'listNetworks',
            'listIdps',
            'getUser',
            'selfSignedAccessToken',
            'startSelfIssuedLoginSession',
            'listSigningProviders',
        ],
    }
    const selfIssuedLoginPaths = {
        [config.server.userPath]: [
            'getSelfIssuedLoginMode',
            'listSelfIssuedSigningProviderKeys',
            'createSelfIssuedWallet',
            'allocateSelfIssuedWallet',
            'signSelfIssuedAccessToken',
            'getSignSelfIssuedAccessTokenStatus',
            'removeSelfIssuedLoginSession',
        ],
    }

    const apiMiddleware = [
        preAuthRateLimit,
        apiKeyAuth(
            store,
            config.server.dappPath,
            logger.child({ component: 'ApiKeyHandler' })
        ),
        jwtAuth(authService, logger.child({ component: 'JwtHandler' })),
        postAuthRateLimit,
        sessionHandler(
            store,
            allowedPaths,
            logger.child({ component: 'SessionHandler' }),
            selfIssuedLoginPaths
        ),
    ]

    app.use(config.server.userPath, ...apiMiddleware)
    app.use(config.server.dappPath, ...apiMiddleware)

    logger.info({ ...config.server, port }, 'Server configuration')

    const kernelInfo = config.kernel

    const hashingSchemeVersion: HASHING_SCHEME_VERSION =
        config.hashingScheme?.version ?? 'HASHING_SCHEME_VERSION_V3'

    signingWorker = new SigningWorker({
        intervalMs: config.server.signingWorker.pollInterval,
        signingDrivers: drivers,
        store,
        resolveRunContext: createServiceAccountRunContextResolver({
            store,
            notificationService,
            logger: logger.child({ component: 'SigningWorker' }),
        }),
        hashingSchemeVersion,
    })
    signingWorker.start()

    // register dapp API handlers
    dapp({
        route: config.server.dappPath,
        app,
        logger,
        server,
        kernelInfo,
        dappUrl: dappApiUrl,
        userUrl: publicUrl,
        serverConfig: config.server,
        notificationService,
        store,
        deps: { signingDrivers: drivers },
        hashingSchemeVersion,
    })

    // The descriptors are read once. A file that cannot be used stops the start.
    const descriptorsPath = config.clearSigning?.descriptorsPath
    const descriptorService = descriptorsPath
        ? await InMemoryDescriptorService.fromFolder(
              descriptorsPath,
              defaultDescriberRegistry,
              logger.child({ component: 'descriptor-service' })
          )
        : new InMemoryDescriptorService()

    // register user API handlers
    user({
        route: config.server.userPath,
        app,
        logger,
        kernelInfo,
        userUrl: publicUrl,
        notificationService,
        drivers,
        store,
        hashingSchemeVersion,
        adminUserId: config.server.admin,
        serverStatus: serverStatusService,
        configManaged: configManagedIds(config),
        descriptorService,
    })

    const { userPath, dappPath } = config.server
    const isApiPath = (path: string) =>
        path === userPath ||
        path === dappPath ||
        path.startsWith(`${userPath}/`) ||
        path.startsWith(`${dappPath}/`)

    // register web handler
    web(app, server, userApiUrl, dappApiUrl, isApiPath)

    app.use(
        errorHandler(logger.child({ component: 'ErrorHandler' }), isApiPath)
    )

    isReady = true

    logger.info(
        `Wallet Gateway (version: ${GATEWAY_VERSION}) initialization complete`
    )
    logger.info(`Wallet Gateway UI available on ${publicUrl}`)
    logger.info(`dApp API available on ${dappApiUrl}`)
}
