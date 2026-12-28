// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { SigningProvider } from '@canton-network/core-signing-lib'
import type { StoreSql as SigningStoreSql } from '@canton-network/core-signing-store-sql'
import type { Logger } from 'pino'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { signingProvidersConfigSchema } from './config/Config.ts'
import { ServerNotices } from './notices/server-notices.ts'
import { registerSigningProviders } from './signing-providers-registration.ts'

const providerConstructors = vi.hoisted(() => {
    const mockDriver = (signingProvider: string) =>
        vi.fn(function (this: { signingProvider: string }) {
            this.signingProvider = signingProvider
        })

    return {
        bitgo: mockDriver('bitgo'),
        blockdaemon: mockDriver('blockdaemon'),
        dfns: mockDriver('dfns'),
        dsrv: mockDriver('dsrv'),
        fireblocks: mockDriver('fireblocks'),
        privy: mockDriver('privy'),
        securosys: mockDriver('securosys'),
    }
})

vi.mock('@canton-network/core-signing-bitgo', () => ({
    default: providerConstructors.bitgo,
}))
vi.mock('@canton-network/core-signing-blockdaemon', async (importOriginal) => {
    const actual =
        await importOriginal<
            typeof import('@canton-network/core-signing-blockdaemon')
        >()
    return {
        ...actual, // need exported values for caip2
        default: providerConstructors.blockdaemon,
    }
})
vi.mock('@canton-network/core-signing-dfns', () => ({
    default: providerConstructors.dfns,
}))
vi.mock('@canton-network/core-signing-dsrv', () => ({
    default: providerConstructors.dsrv,
}))
vi.mock('@canton-network/core-signing-fireblocks', () => ({
    default: providerConstructors.fireblocks,
}))
vi.mock('@canton-network/core-signing-privy', () => ({
    default: providerConstructors.privy,
}))
vi.mock('@canton-network/core-signing-securosys', () => ({
    default: providerConstructors.securosys,
}))

const signingProviderEnvVars = [
    'FIREBLOCKS_API_KEY',
    'FIREBLOCKS_SECRET',
    'FIREBLOCKS_API_PATH',
    'BLOCKDAEMON_API_KEY',
    'BLOCKDAEMON_API_URL',
    'BLOCKDAEMON_CAIP2',
    'DFNS_ORG_ID',
    'DFNS_BASE_URL',
    'DFNS_CRED_ID',
    'DFNS_PRIVATE_KEY',
    'DFNS_AUTH_TOKEN',
    'SECUROSYS_TSB_BASE_URL',
    'SECUROSYS_TSB_KEY_MANAGEMENT_API_KEY',
    'SECUROSYS_TSB_KEY_OPERATION_API_KEY',
    'SECUROSYS_TSB_BEARER_TOKEN',
    'SECUROSYS_TSB_MTLS_P12_PATH',
    'SECUROSYS_TSB_MTLS_P12_PASSWORD',
    'SECUROSYS_TSB_KEY_PASSWORD',
    'SECUROSYS_TSB_SIGNATURE_ALGORITHM',
    'BITGO_ACCESS_TOKEN',
    'BITGO_API_URL',
    'BITGO_ENTERPRISE_ID',
    'BITGO_COIN',
    'DSRV_SIGNING_API_TOKEN',
    'PRIVY_APP_SECRET',
    'PRIVY_AUTHORIZATION_KEY',
]

describe('registerSigningProviders', () => {
    const signingStore = {} as SigningStoreSql
    const logger = {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        child: vi.fn(),
    } as unknown as Logger
    let notices: ServerNotices

    beforeEach(() => {
        vi.clearAllMocks()
        notices = new ServerNotices(logger)
        // Local .env can already define these. unstubAllEnvs restores
        // that inherited value, so absence tests must start from an empty stub.
        for (const envVar of signingProviderEnvVars) {
            vi.stubEnv(envVar, '')
        }
    })

    afterEach(() => vi.unstubAllEnvs())

    describe('legacy mode (signingProviders omitted)', () => {
        test('registers participant and wallet kernel by default', () => {
            const drivers = registerSigningProviders(
                undefined,
                signingStore,
                logger,
                notices
            )

            expect(drivers[SigningProvider.PARTICIPANT]).toBeDefined()
            expect(drivers[SigningProvider.WALLET_KERNEL]).toBeDefined()
        })

        test('warns about legacy mode and only logs unavailable providers', () => {
            registerSigningProviders(undefined, undefined, logger, notices)

            expect(notices.list()).toEqual([
                expect.objectContaining({
                    id: 'signing-providers-legacy-mode',
                    severity: 'warning',
                }),
            ])
            expect(logger.info).toHaveBeenCalledWith(
                'The Wallet Kernel signing provider is not registered because signingStore is not configured.'
            )
            expect(logger.info).toHaveBeenCalledWith(
                'Fireblocks is not registered because FIREBLOCKS_API_KEY and FIREBLOCKS_SECRET are not set.'
            )
        })

        test('does not register wallet kernel when signingStore is unavailable', () => {
            const drivers = registerSigningProviders(
                undefined,
                undefined,
                logger,
                notices
            )

            expect(Object.keys(drivers)).toEqual([SigningProvider.PARTICIPANT])
        })

        test('registers external providers from environment variables', () => {
            vi.stubEnv('FIREBLOCKS_API_KEY', 'fireblocks-key')
            vi.stubEnv('FIREBLOCKS_SECRET', 'fireblocks-secret')
            vi.stubEnv('FIREBLOCKS_API_PATH', 'https://fireblocks.env/v1')
            vi.stubEnv('BLOCKDAEMON_API_KEY', 'blockdaemon-key')
            vi.stubEnv('BLOCKDAEMON_API_URL', 'https://blockdaemon.env')
            vi.stubEnv('BLOCKDAEMON_CAIP2', 'canton:mainnet')
            vi.stubEnv('DFNS_ORG_ID', 'dfns-org')
            vi.stubEnv('DFNS_BASE_URL', 'https://dfns.env')
            vi.stubEnv('DFNS_CRED_ID', 'dfns-credential')
            vi.stubEnv('DFNS_PRIVATE_KEY', 'dfns-private-key')
            vi.stubEnv('DFNS_AUTH_TOKEN', 'dfns-token')
            vi.stubEnv('SECUROSYS_TSB_BASE_URL', 'https://securosys.env')
            vi.stubEnv('SECUROSYS_TSB_KEY_MANAGEMENT_API_KEY', 'management-key')
            vi.stubEnv('SECUROSYS_TSB_KEY_OPERATION_API_KEY', 'operation-key')
            vi.stubEnv('SECUROSYS_TSB_MTLS_P12_PATH', '/env/client.p12')
            vi.stubEnv('SECUROSYS_TSB_SIGNATURE_ALGORITHM', 'SHA256_WITH_ECDSA')
            vi.stubEnv('BITGO_ACCESS_TOKEN', 'bitgo-token')
            vi.stubEnv('BITGO_API_URL', 'https://bitgo.env')
            vi.stubEnv('BITGO_ENTERPRISE_ID', 'bitgo-enterprise')
            vi.stubEnv('BITGO_COIN', 'tcanton')

            registerSigningProviders(undefined, signingStore, logger, notices)

            expect(providerConstructors.fireblocks).toHaveBeenCalledWith(
                expect.objectContaining({
                    apiPath: 'https://fireblocks.env/v1',
                })
            )
            expect(providerConstructors.blockdaemon).toHaveBeenCalledWith({
                baseUrl: 'https://blockdaemon.env',
                apiKey: 'blockdaemon-key',
                caip2: 'canton:mainnet',
            })
            expect(providerConstructors.dfns).toHaveBeenCalledWith(
                expect.objectContaining({
                    orgId: 'dfns-org',
                    baseUrl: 'https://dfns.env',
                    credentials: expect.objectContaining({
                        credId: 'dfns-credential',
                    }),
                })
            )
            expect(providerConstructors.securosys).toHaveBeenCalledWith(
                expect.objectContaining({
                    baseUrl: 'https://securosys.env',
                    mtlsP12Path: '/env/client.p12',
                    signatureAlgorithm: 'SHA256_WITH_ECDSA',
                })
            )
            expect(providerConstructors.bitgo).toHaveBeenCalledWith({
                accessToken: 'bitgo-token',
                baseUrl: 'https://bitgo.env',
                enterpriseId: 'bitgo-enterprise',
                coin: 'tcanton',
            })
        })

        test('does not register DSRV', () => {
            const drivers = registerSigningProviders(
                undefined,
                signingStore,
                logger,
                notices
            )

            expect(drivers[SigningProvider.DSRV]).toBeUndefined()
            expect(providerConstructors.dsrv).not.toHaveBeenCalled()
        })

        test('does not register Privy', () => {
            vi.stubEnv('PRIVY_APP_SECRET', 'app-secret')
            vi.stubEnv('PRIVY_AUTHORIZATION_KEY', 'authorization-key')

            const drivers = registerSigningProviders(
                undefined,
                signingStore,
                logger,
                notices
            )

            expect(drivers[SigningProvider.PRIVY]).toBeUndefined()
            expect(providerConstructors.privy).not.toHaveBeenCalled()
        })
    })

    describe('explicit mode (signingProviders present)', () => {
        test('registers no drivers and warns when the object is empty', () => {
            expect(
                registerSigningProviders(
                    signingProvidersConfigSchema.parse({}),
                    signingStore,
                    logger,
                    notices
                )
            ).toEqual({})
            expect(notices.list()).toEqual([
                expect.objectContaining({
                    id: 'signing-providers-none',
                    severity: 'warning',
                }),
            ])
        })

        test('warns when no listed provider is available', () => {
            registerSigningProviders(
                signingProvidersConfigSchema.parse({ fireblocks: {} }),
                signingStore,
                logger,
                notices
            )

            expect(notices.list().map((notice) => notice.id)).toEqual([
                'signing-provider-unavailable:fireblocks',
                'signing-providers-none',
            ])
        })

        test('registers only opted-in providers', () => {
            const drivers = registerSigningProviders(
                signingProvidersConfigSchema.parse({
                    participant: {},
                    fireblocks: {},
                }),
                signingStore,
                logger,
                notices
            )

            expect(Object.keys(drivers)).toEqual([SigningProvider.PARTICIPANT])
            expect(drivers[SigningProvider.WALLET_KERNEL]).toBeUndefined()
            expect(drivers[SigningProvider.FIREBLOCKS]).toBeUndefined()
        })

        test('reads secrets from configured env var names', () => {
            vi.stubEnv('FIREBLOCKS_API_KEY', 'default-key')
            vi.stubEnv('FIREBLOCKS_SECRET', 'default-secret')
            vi.stubEnv('MY_FIREBLOCKS_API_KEY', 'custom-key')
            vi.stubEnv('MY_FIREBLOCKS_SECRET', 'custom-secret')
            vi.stubEnv('BITGO_ACCESS_TOKEN', 'default-token')
            vi.stubEnv('MY_BITGO_TOKEN', 'custom-token')

            registerSigningProviders(
                signingProvidersConfigSchema.parse({
                    fireblocks: {
                        apiKeyEnv: 'MY_FIREBLOCKS_API_KEY',
                        secretEnv: 'MY_FIREBLOCKS_SECRET',
                    },
                    bitgo: {
                        accessTokenEnv: 'MY_BITGO_TOKEN',
                        enterpriseId: 'enterprise',
                    },
                }),
                signingStore,
                logger,
                notices
            )

            expect(providerConstructors.fireblocks).toHaveBeenCalledWith(
                expect.objectContaining({
                    defaultKeyInfo: {
                        apiKey: 'custom-key',
                        apiSecret: 'custom-secret',
                    },
                })
            )
            expect(providerConstructors.bitgo).toHaveBeenCalledWith({
                accessToken: 'custom-token',
                baseUrl: 'https://app.bitgo.com',
                enterpriseId: 'enterprise',
                coin: undefined,
            })
        })

        describe('Participant', () => {
            test('registers when opted in', () => {
                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({ participant: {} }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.PARTICIPANT]).toBeDefined()
            })
        })

        describe('Wallet Kernel', () => {
            test('does not register when signingStore is unavailable', () => {
                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        walletKernel: {},
                    }),
                    undefined,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.WALLET_KERNEL]).toBeUndefined()
            })

            test('registers when opted in and signingStore is available', () => {
                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({ walletKernel: {} }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.WALLET_KERNEL]).toBeDefined()
            })
        })

        describe('Fireblocks', () => {
            test('does not register when required secrets are missing', () => {
                vi.stubEnv('FIREBLOCKS_API_KEY', 'api-key')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        fireblocks: {},
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.FIREBLOCKS]).toBeUndefined()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:fireblocks',
                        severity: 'warning',
                        message:
                            'Fireblocks is unavailable because the environment variables named by signingProviders.fireblocks.apiKeyEnv and secretEnv are not set. Set them, or remove signingProviders.fireblocks.',
                    }),
                ])
            })

            test('registers with config and secrets', () => {
                vi.stubEnv('FIREBLOCKS_API_KEY', 'api-key')
                vi.stubEnv('FIREBLOCKS_SECRET', 'api-secret')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        fireblocks: {
                            apiPath: 'https://fireblocks.example/v1',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.FIREBLOCKS]).toBeDefined()
                expect(providerConstructors.fireblocks).toHaveBeenCalledWith(
                    expect.objectContaining({
                        apiPath: 'https://fireblocks.example/v1',
                    })
                )
            })
        })

        describe('Blockdaemon', () => {
            test('does not register when the API key is missing', () => {
                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        blockdaemon: { baseUrl: 'https://blockdaemon.example' },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.BLOCKDAEMON]).toBeUndefined()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:blockdaemon',
                        severity: 'warning',
                        message:
                            'Blockdaemon is unavailable because the environment variable named by signingProviders.blockdaemon.apiKeyEnv is not set. Set it, or remove signingProviders.blockdaemon.',
                    }),
                ])
            })

            test('registers with config and API key', () => {
                vi.stubEnv('BLOCKDAEMON_API_KEY', 'api-key')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        blockdaemon: {
                            baseUrl: 'https://blockdaemon.example',
                            caip2: 'canton:mainnet',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.BLOCKDAEMON]).toBeDefined()
                expect(providerConstructors.blockdaemon).toHaveBeenCalledWith({
                    baseUrl: 'https://blockdaemon.example',
                    apiKey: 'api-key',
                    caip2: 'canton:mainnet',
                })
            })
        })

        describe('Securosys', () => {
            test('rejects config without a base URL', () => {
                expect(() =>
                    signingProvidersConfigSchema.parse({ securosys: {} })
                ).toThrow()
            })

            test('registers with API-key authentication', () => {
                vi.stubEnv(
                    'SECUROSYS_TSB_KEY_MANAGEMENT_API_KEY',
                    'management-key'
                )
                vi.stubEnv(
                    'SECUROSYS_TSB_KEY_OPERATION_API_KEY',
                    'operation-key'
                )

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        securosys: {
                            baseUrl: 'https://securosys.example',
                            signatureAlgorithm: 'EDDSA',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.SECUROSYS]).toBeDefined()
                expect(providerConstructors.securosys).toHaveBeenCalledWith(
                    expect.objectContaining({
                        baseUrl: 'https://securosys.example',
                        keyManagementApiKey: 'management-key',
                        keyOperationApiKey: 'operation-key',
                        signatureAlgorithm: 'EDDSA',
                    })
                )
            })

            test('registers with bearer-token authentication without API keys', () => {
                vi.stubEnv('SECUROSYS_TSB_BEARER_TOKEN', 'bearer-token')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        securosys: { baseUrl: 'https://securosys.example' },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.SECUROSYS]).toBeDefined()
                expect(providerConstructors.securosys).toHaveBeenCalledWith(
                    expect.objectContaining({
                        baseUrl: 'https://securosys.example',
                        bearerToken: 'bearer-token',
                    })
                )
            })

            test('registers with mTLS authentication without API keys', () => {
                vi.stubEnv('SECUROSYS_TSB_MTLS_P12_PASSWORD', 'p12-password')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        securosys: {
                            baseUrl: 'https://securosys.example',
                            mtlsP12Path: '/secrets/client.p12',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.SECUROSYS]).toBeDefined()
                expect(providerConstructors.securosys).toHaveBeenCalledWith(
                    expect.objectContaining({
                        baseUrl: 'https://securosys.example',
                        mtlsP12Path: '/secrets/client.p12',
                        mtlsP12Password: 'p12-password',
                    })
                )
            })
        })

        describe('Dfns', () => {
            test('rejects config without orgId or credId', () => {
                expect(() =>
                    signingProvidersConfigSchema.parse({ dfns: {} })
                ).toThrow()
            })

            test('does not register when required secrets are missing', () => {
                vi.stubEnv('DFNS_PRIVATE_KEY', 'private-key')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        dfns: { orgId: 'org-id', credId: 'credential-id' },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.DFNS]).toBeUndefined()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:dfns',
                        severity: 'warning',
                        message:
                            'Dfns is unavailable because the environment variables named by signingProviders.dfns.privateKeyEnv and authTokenEnv are not set. Set them, or remove signingProviders.dfns.',
                    }),
                ])
            })

            test('registers with config and secrets', () => {
                vi.stubEnv('DFNS_PRIVATE_KEY', 'private-key')
                vi.stubEnv('DFNS_AUTH_TOKEN', 'auth-token')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        dfns: {
                            orgId: 'org-id',
                            credId: 'credential-id',
                            baseUrl: 'https://dfns.example',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.DFNS]).toBeDefined()
                expect(providerConstructors.dfns).toHaveBeenCalledWith({
                    orgId: 'org-id',
                    baseUrl: 'https://dfns.example',
                    credentials: {
                        credId: 'credential-id',
                        privateKey: 'private-key',
                        authToken: 'auth-token',
                    },
                })
            })
        })

        describe('BitGo', () => {
            test('does not register when access token is missing', () => {
                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        bitgo: {},
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.BITGO]).toBeUndefined()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:bitgo',
                        severity: 'warning',
                        message:
                            'BitGo is unavailable because the environment variable named by signingProviders.bitgo.accessTokenEnv is not set. Set it, or remove signingProviders.bitgo.',
                    }),
                ])
            })

            test('registers without enterprise ID and warns about limited functionality', () => {
                vi.stubEnv('BITGO_ACCESS_TOKEN', 'access-token')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({ bitgo: {} }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.BITGO]).toBeDefined()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-config:bitgo.enterpriseId',
                        message: expect.stringContaining(
                            'signingProviders.bitgo.enterpriseId is not set'
                        ),
                    }),
                ])
            })
        })

        describe('DSRV', () => {
            test('rejects config without a base URL', () => {
                expect(() =>
                    signingProvidersConfigSchema.parse({ dsrv: {} })
                ).toThrow()
            })

            test('registers with the bearer token from the default env var', () => {
                vi.stubEnv('DSRV_SIGNING_API_TOKEN', 'gw-token')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        dsrv: { baseUrl: 'https://dsrv.example' },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.DSRV]).toBeDefined()
                expect(providerConstructors.dsrv).toHaveBeenCalledWith({
                    baseUrl: 'https://dsrv.example',
                    bearerToken: 'gw-token',
                })
                expect(notices.list()).toEqual([])
            })

            test('reads the bearer token from the configured env var name', () => {
                vi.stubEnv('DSRV_SIGNING_API_TOKEN', 'default-token')
                vi.stubEnv('MY_DSRV_TOKEN', 'custom-token')

                registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        dsrv: {
                            baseUrl: 'https://dsrv.example',
                            bearerTokenEnv: 'MY_DSRV_TOKEN',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(providerConstructors.dsrv).toHaveBeenCalledWith({
                    baseUrl: 'https://dsrv.example',
                    bearerToken: 'custom-token',
                })
            })

            test('does not register when the bearer token is missing', () => {
                vi.stubEnv('OTHER_TOKEN', 'not-this-one')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        dsrv: {
                            baseUrl: 'https://dsrv.example',
                            bearerTokenEnv: 'MY_DSRV_TOKEN',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.DSRV]).toBeUndefined()
                expect(providerConstructors.dsrv).not.toHaveBeenCalled()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:dsrv',
                        severity: 'warning',
                        message:
                            'DSRV is unavailable because signingProviders.dsrv.baseUrl is empty or the environment variable named by signingProviders.dsrv.bearerTokenEnv is not set. Set them, or remove signingProviders.dsrv.',
                    }),
                ])
            })

            test('does not register when the base URL is empty', () => {
                vi.stubEnv('DSRV_SIGNING_API_TOKEN', 'gw-token')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        dsrv: { baseUrl: '' },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.DSRV]).toBeUndefined()
                expect(providerConstructors.dsrv).not.toHaveBeenCalled()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:dsrv',
                        severity: 'warning',
                    }),
                ])
            })

            test('is not registered unless opted in', () => {
                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({ participant: {} }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.DSRV]).toBeUndefined()
                expect(providerConstructors.dsrv).not.toHaveBeenCalled()
            })
        })

        describe('Privy', () => {
            const privy = {
                appId: 'privy-app',
                participantId: 'participant1::1220abcd',
                privyPolicyIds: ['policy-1'],
            }

            test('registers with the secrets from the default env vars', () => {
                vi.stubEnv('PRIVY_APP_SECRET', 'app-secret')
                vi.stubEnv('PRIVY_AUTHORIZATION_KEY', 'authorization-key')

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({ privy }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.PRIVY]).toBeDefined()
                expect(providerConstructors.privy).toHaveBeenCalledWith(
                    {
                        appId: 'privy-app',
                        appSecret: 'app-secret',
                        authorizationKey: 'authorization-key',
                        participantId: 'participant1::1220abcd',
                        privyPolicyIds: ['policy-1'],
                    },
                    signingStore
                )
                expect(notices.list()).toEqual([])
            })

            test('reads the secrets from the configured env var names', () => {
                vi.stubEnv('MY_PRIVY_SECRET', 'custom-secret')
                vi.stubEnv('MY_PRIVY_KEY', 'custom-key')

                registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        privy: {
                            ...privy,
                            appSecretEnv: 'MY_PRIVY_SECRET',
                            authorizationKeyEnv: 'MY_PRIVY_KEY',
                        },
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(providerConstructors.privy).toHaveBeenCalledWith(
                    expect.objectContaining({
                        appSecret: 'custom-secret',
                        authorizationKey: 'custom-key',
                    }),
                    signingStore
                )
            })

            test('reports a driver that refuses its config instead of failing startup', () => {
                vi.stubEnv('PRIVY_APP_SECRET', 'app-secret')
                vi.stubEnv('PRIVY_AUTHORIZATION_KEY', 'not-a-key')
                providerConstructors.privy.mockImplementationOnce(function () {
                    throw new Error(
                        'The Privy authorization key must be a base64 PKCS#8 P-256 private key.'
                    )
                })

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        privy,
                    }),
                    signingStore,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.PRIVY]).toBeUndefined()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:privy',
                        severity: 'warning',
                        message: expect.stringContaining('authorization key'),
                    }),
                ])
                expect(JSON.stringify(notices.list())).not.toContain(
                    'not-a-key'
                )
            })

            test.each([
                ['the authorization key', undefined, signingStore],
                ['signingStore', 'authorization-key', undefined],
            ])('does not register without %s', (_name, key, store) => {
                vi.stubEnv('PRIVY_APP_SECRET', 'app-secret')
                vi.stubEnv('PRIVY_AUTHORIZATION_KEY', key)

                const drivers = registerSigningProviders(
                    signingProvidersConfigSchema.parse({
                        participant: {},
                        privy,
                    }),
                    store,
                    logger,
                    notices
                )

                expect(drivers[SigningProvider.PRIVY]).toBeUndefined()
                expect(providerConstructors.privy).not.toHaveBeenCalled()
                expect(notices.list()).toEqual([
                    expect.objectContaining({
                        id: 'signing-provider-unavailable:privy',
                        severity: 'warning',
                    }),
                ])
            })
        })
    })
})
