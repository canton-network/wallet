// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { cantonCaip2Values } from '@canton-network/core-signing-blockdaemon'
import { storeConfigSchema as signingStoreConfigSchema } from '@canton-network/core-signing-store-sql'
import {
    authFromEnvSchema,
    authSchema,
    idpSchema,
} from '@canton-network/core-wallet-auth'
import {
    storeConfigSchema,
    bootstrapConfigSchema,
    networkSchema,
} from '@canton-network/core-wallet-store'
import { z } from 'zod'

export const kernelInfoSchema = z.object({
    id: z.string(),
    publicUrl: z.string().optional().meta({
        description:
            'The public base URL of the gateway, if available (e.g. https://wallet.example.com). This determines what browsers will try to use to connect, and is useful when using reverse proxies. If omitted, this will be derived from the server configuration.',
    }),
    clientType: z.union([
        z.literal('browser'),
        z.literal('desktop'),
        z.literal('mobile'),
        z.literal('remote'),
    ]),
})

export const serverConfigSchema = z.object({
    port: z.number().default(3030).meta({
        description:
            'The port on which the NodeJS service will listen. Defaults to 3030.',
    }),
    dappPath: z.string().default('/api/v0/dapp').meta({
        description: 'The path serving the dapp API. Defaults /api/v0/dapp',
    }),
    userPath: z.string().default('/api/v0/user').meta({
        description: 'The path serving the user API. Defaults /api/v0/user',
    }),
    allowedOrigins: z
        .union([z.literal('*'), z.array(z.string())])
        .default('*')
        .meta({
            description:
                'Allowed CORS origins, typically corresponding to which external dApps are allowed to connect. Use "*" to allow all origins, or set an array of origin strings.',
        }),

    // @deprecated, the NodeJS server always listens on all network interfaces
    host: z.string().optional().meta({
        deprecated: true,
        description:
            'The host interface the server binds to. Deprecated as the service always listens on all network interfaces. Will be removed in a future release.',
    }),
    // @deprecated since this field does not actually control TLS termination
    tls: z.boolean().optional().meta({
        deprecated: true,
        description:
            'Deprecated, this option no longer has any effect. Will be removed in a future release.',
    }),
    requestSizeLimit: z.string().default('1mb').meta({
        description: 'The maximum size of incoming requests. Defaults to 1mb.',
    }),
    requestRateLimit: z.number().default(10000).meta({
        description:
            'The maximum number of requests per minute from a single IP address. Defaults to 10000.',
    }),
    trustProxy: z
        .union([z.boolean(), z.number().int().min(0), z.string()])
        .default(false)
        .meta({
            description:
                'Express trust proxy setting used to resolve client IP addresses when running behind reverse proxies/load balancers. Set this correctly in production (for example 1 for a single trusted proxy hop). Defaults to false.',
        }),
    admin: z.string().optional().meta({
        description:
            'The user ID of the admin user: the value of the JWT "sub" claim, or of "daml.com.usr" for self-issued tokens. If set, requests from this user will be granted admin privileges.',
    }),
    signingWorker: z
        .object({
            pollInterval: z.number().int().positive().default(5000).meta({
                description:
                    'Interval in milliseconds for the signing worker to poll external signing providers on pending transactions. Defaults to 5000.',
            }),
        })
        .prefault({}),
})

const loggingConfigSchema = z
    .object({
        level: z
            .enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
            .optional()
            .meta({
                description:
                    'The log level for the gateway. If omitted, defaults to info.',
            }),
        format: z.enum(['json', 'pretty']).optional().meta({
            description:
                'The log format for the gateway. If omitted, defaults to pretty.',
        }),
    })
    .meta({
        description:
            'Optional logging configuration. If omitted, defaults will be used.',
    })

const authFromEnvOrConfig = z.union([authSchema, authFromEnvSchema])

const bootstrapFromEnv = bootstrapConfigSchema
    .extend({
        networks: z.array(
            networkSchema.extend({
                auth: authFromEnvOrConfig,
                adminAuth: authFromEnvOrConfig.optional(),
                serviceAccountAuth: authFromEnvOrConfig.optional(),
            })
        ),
    })
    .optional()
    .meta({
        deprecated: true,
        description:
            'Deprecated, use the top-level idps and networks instead. Identity providers and networks that are only written to the database if it is empty. Move an entry to idps or networks with the same id to keep its existing wallets. Will be removed in a future release.',
    })

const configNetworkSchema = networkSchema.extend({
    auth: authFromEnvOrConfig,
    adminAuth: authFromEnvOrConfig.optional(),
    serviceAccountAuth: authFromEnvOrConfig.optional(),
})

const configIdpsSchema = z.array(idpSchema).default([]).meta({
    description:
        'Identity providers managed by this config file. They are written to the database on every start and cannot be changed at runtime.',
})

const configNetworksSchema = z.array(configNetworkSchema).default([]).meta({
    description:
        'Networks managed by this config file. They are written to the database on every start and cannot be changed at runtime. Each network must reference an identity provider from idps.',
})

const secretEnvName = (defaultName: string, purpose: string) =>
    z
        .string()
        .default(defaultName)
        .meta({
            description: `Name of the environment variable that holds ${purpose}. The secret value stays in the environment and is never stored in the config file.`,
        })

export const signingProvidersConfigSchema = z
    .object({
        walletKernel: z.object({}).optional().meta({
            description:
                'Include this object to opt in the Wallet Kernel internal signing provider. Requires signingStore.',
        }),
        participant: z.object({}).optional().meta({
            description:
                'Include this object to opt in the participant signing provider.',
        }),
        fireblocks: z
            .object({
                apiPath: z
                    .string()
                    .default('https://api.fireblocks.io/v1')
                    .meta({
                        description: 'Fireblocks API URL.',
                    }),
                apiKeyEnv: secretEnvName(
                    'FIREBLOCKS_API_KEY',
                    'the Fireblocks API key'
                ),
                secretEnv: secretEnvName(
                    'FIREBLOCKS_SECRET',
                    'the Fireblocks API secret'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in Fireblocks. Secrets are read from the environment variables named by apiKeyEnv and secretEnv.',
            }),
        blockdaemon: z
            .object({
                baseUrl: z
                    .string()
                    .default('http://localhost:5080/api/cwp/canton')
                    .meta({
                        description: 'Blockdaemon API URL.',
                    }),
                caip2: z
                    .enum(cantonCaip2Values)
                    .default('canton:testnet')
                    .meta({
                        description: 'Blockdaemon CAIP-2 network identifier.',
                    }),
                apiKeyEnv: secretEnvName(
                    'BLOCKDAEMON_API_KEY',
                    'the Blockdaemon API key'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in Blockdaemon. The API key is read from the environment variable named by apiKeyEnv.',
            }),
        dfns: z
            .object({
                orgId: z.string().meta({
                    description: 'Dfns organization ID.',
                }),
                baseUrl: z.string().default('https://api.dfns.io').meta({
                    description: 'Dfns API URL.',
                }),
                credId: z.string().meta({
                    description: 'Dfns service account credential ID.',
                }),
                privateKeyEnv: secretEnvName(
                    'DFNS_PRIVATE_KEY',
                    'the Dfns service account private key'
                ),
                authTokenEnv: secretEnvName(
                    'DFNS_AUTH_TOKEN',
                    'the Dfns service account auth token'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in Dfns. Requires orgId and credId. Secrets are read from the environment variables named by privateKeyEnv and authTokenEnv.',
            }),
        securosys: z
            .object({
                baseUrl: z.string().meta({
                    description: 'Securosys TSB service URL.',
                }),
                mtlsP12Path: z.string().optional().meta({
                    description:
                        'Path to a PKCS#12 client certificate when TSB requires mTLS.',
                }),
                signatureAlgorithm: z.string().default('EDDSA').meta({
                    description: 'Securosys TSB signature algorithm.',
                }),
                keyManagementApiKeyEnv: secretEnvName(
                    'SECUROSYS_TSB_KEY_MANAGEMENT_API_KEY',
                    'the Securosys key-management API key'
                ),
                keyOperationApiKeyEnv: secretEnvName(
                    'SECUROSYS_TSB_KEY_OPERATION_API_KEY',
                    'the Securosys key-operation API key'
                ),
                bearerTokenEnv: secretEnvName(
                    'SECUROSYS_TSB_BEARER_TOKEN',
                    'the Securosys bearer token'
                ),
                mtlsP12PasswordEnv: secretEnvName(
                    'SECUROSYS_TSB_MTLS_P12_PASSWORD',
                    'the Securosys PKCS#12 password'
                ),
                keyPasswordEnv: secretEnvName(
                    'SECUROSYS_TSB_KEY_PASSWORD',
                    'the Securosys key password'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in Securosys. Requires baseUrl. Secrets are read from the environment variables named by the *Env fields.',
            }),
        bitgo: z
            .object({
                baseUrl: z.string().default('https://app.bitgo.com').meta({
                    description: 'BitGo API base URL.',
                }),
                enterpriseId: z.string().optional().meta({
                    description:
                        'BitGo enterprise ID. Required for wallet creation.',
                }),
                coin: z.string().optional().meta({
                    description:
                        'BitGo Canton coin identifier. Auto-detected from the API URL when omitted.',
                }),
                accessTokenEnv: secretEnvName(
                    'BITGO_ACCESS_TOKEN',
                    'the BitGo access token'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in BitGo. The access token is read from the environment variable named by accessTokenEnv.',
            }),
        dsrv: z
            .object({
                baseUrl: z.string().meta({
                    description:
                        'DSRV signing API base URL. Requests go to {baseUrl}/api/signing/{operation}.',
                }),
                bearerTokenEnv: secretEnvName(
                    'DSRV_SIGNING_API_TOKEN',
                    'the DSRV signing API bearer token'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in DSRV. Requires baseUrl. The bearer token is read from the environment variable named by bearerTokenEnv and sent as Authorization: Bearer; it identifies the calling Wallet Gateway, not the user or the request. Not available in legacy discovery mode.',
            }),
        privy: z
            .object({
                appId: z.string().min(1).meta({
                    description: 'Privy app ID.',
                }),
                participantId: z.string().min(1).meta({
                    description:
                        'The participant that hosts the parties of Privy keys (name::1220...). The driver signs a party topology only for this participant.',
                }),
                privyPolicyIds: z.array(z.string().min(1)).min(1).meta({
                    description:
                        'Privy policy IDs that every key the driver creates gets, and every key it signs with must carry.',
                }),
                appSecretEnv: secretEnvName(
                    'PRIVY_APP_SECRET',
                    'the Privy app secret'
                ),
                authorizationKeyEnv: secretEnvName(
                    'PRIVY_AUTHORIZATION_KEY',
                    'the Privy authorization private key (base64 PKCS#8 P-256) that owns the keys'
                ),
            })
            .optional()
            .meta({
                description:
                    'Include this object to opt in Privy. Requires appId, participantId, privyPolicyIds and signingStore. The app secret and the authorization private key are read from the environment variables named by appSecretEnv and authorizationKeyEnv. Not available in legacy discovery mode.',
            }),
    })
    .meta({
        description:
            'Explicit signing provider configuration. When omitted, the Wallet Gateway uses legacy discovery: every provider is available if its required environment variables are set. When present, only listed providers are registered; non-secret settings come from this object, and secrets are read from environment variables named by the *Env fields.',
    })

const hashingSchemeSchema = z
    .object({
        version: z
            .enum(['HASHING_SCHEME_VERSION_V2', 'HASHING_SCHEME_VERSION_V3'])
            .meta({
                description:
                    'Hashing scheme version for the ledger. If omitted, defaults to HASHING_SCHEME_VERSION_V3',
            }),
    })
    .optional()

// Includes secrets for networks as env vars, rather than defined explicitly
export const rawConfigSchema = z.object({
    kernel: kernelInfoSchema,
    server: serverConfigSchema.prefault({}),
    logging: z.preprocess((val) => val ?? {}, loggingConfigSchema).optional(),
    store: storeConfigSchema,
    signingStore: signingStoreConfigSchema.optional(),
    signingProviders: signingProvidersConfigSchema.optional(),
    idps: configIdpsSchema,
    networks: configNetworksSchema,
    bootstrap: bootstrapFromEnv,
    hashingScheme: hashingSchemeSchema,
})

export const configSchema = z.object({
    kernel: kernelInfoSchema,
    server: serverConfigSchema.prefault({}),
    logging: z.preprocess((val) => val ?? {}, loggingConfigSchema).optional(),
    store: storeConfigSchema,
    signingStore: signingStoreConfigSchema.optional(),
    signingProviders: signingProvidersConfigSchema.optional(),
    idps: z.array(idpSchema),
    networks: z.array(networkSchema),
    bootstrap: bootstrapConfigSchema,
    hashingScheme: hashingSchemeSchema,
})

export type KernelInfo = z.infer<typeof kernelInfoSchema>
export type ServerConfig = z.infer<typeof serverConfigSchema>
export type SigningProvidersConfig = z.infer<
    typeof signingProvidersConfigSchema
>
export type RawConfig = z.infer<typeof rawConfigSchema>
export type Config = z.infer<typeof configSchema>
