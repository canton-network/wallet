// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export * as v3_6 from './generated-clients/openapi-3.6.4.ts'
export * as v3_7 from './generated-clients/openapi-3.7.2.ts'
export * as v3_6_async from './generated-clients/asyncapi-3.6.4.ts'
export * as v3_7_async from './generated-clients/asyncapi-3.7.2.ts'
import * as asyncapi_v3_6 from './generated-clients/asyncapi-3.6.4.ts'
import * as asyncapi_v3_7 from './generated-clients/asyncapi-3.7.2.ts'
import {
    getPaths as getPaths_v3_6,
    postPaths as postPaths_v3_6,
} from './generated-clients/openapi-3.6.4-paths.ts'
import * as V3_6_provider from './generated-clients/openapi-3.6.4-provider-types.ts'
import * as openapi_v3_6 from './generated-clients/openapi-3.6.4.ts'
import {
    getPaths as getPaths_v3_7,
    postPaths as postPaths_v3_7,
} from './generated-clients/openapi-3.7.2-paths.ts'
import * as V3_7_provider from './generated-clients/openapi-3.7.2-provider-types.ts'
import * as openapi_v3_7 from './generated-clients/openapi-3.7.2.ts'

export * from './utils.ts'

export const supportedLedgerApiVersions = ['3.6', '3.7'] as const
export type LedgerApiVersion = (typeof supportedLedgerApiVersions)[number]

export const supportedAsyncApiVersions = ['3.6', '3.7'] as const
export type AsyncApiVersion = (typeof supportedAsyncApiVersions)[number]

export const ledgerApiByVersion = {
    '3.6': openapi_v3_6,
    '3.7': openapi_v3_7,
} as const

export const asyncApiByVersion = {
    '3.6': asyncapi_v3_6,
    '3.7': asyncapi_v3_7,
} as const

export type LedgerSchemasByVersion = {
    '3.6': openapi_v3_6.components['schemas']
    '3.7': openapi_v3_7.components['schemas']
}

export type LedgerPathsByVersion = {
    '3.6': openapi_v3_6.paths
    '3.7': openapi_v3_7.paths
}

// Includes keys from both types and unions values for shared keys
type Union<A, B> = {
    [K in keyof A | keyof B]:
        | (K extends keyof A ? A[K] : never)
        | (K extends keyof B ? B[K] : never)
}

export type LedgerCommonSchemas = Union<
    LedgerSchemasByVersion['3.6'],
    LedgerSchemasByVersion['3.7']
>

export type LedgerCommonPaths = Union<
    LedgerPathsByVersion['3.6'],
    LedgerPathsByVersion['3.7']
>

export type AsyncChannelsByVersion = {
    '3.6': typeof asyncapi_v3_6.CHANNELS
    '3.7': typeof asyncapi_v3_7.CHANNELS
}

export type AsyncCommonChannels = Union<
    AsyncChannelsByVersion['3.6'],
    AsyncChannelsByVersion['3.7']
>

export type LedgerTypes = V3_6_provider.LedgerTypes | V3_7_provider.LedgerTypes

/** The params of a `ledgerApi` call to any endpoint of the supported versions. */
export type LedgerApiCallParams = LedgerTypes['ledgerApi']['params']

/**
 * The result of a `ledgerApi` call with params `P`. For a union of calls, the
 * union of their results: each call's resource stays paired with its own
 * request method.
 */
export type LedgerApiResultFor<P extends LedgerApiCallParams> = P extends {
    resource: infer Resource
    requestMethod: infer Method
}
    ? Extract<
          LedgerTypes,
          {
              ledgerApi: {
                  params: { resource: Resource; requestMethod: Method }
              }
          }
      >['ledgerApi']['result']
    : never

export * as Provider from './generated-clients/openapi-3.7.2-provider-types.ts'
export { V3_6_provider as V3_6Provider }
export { V3_7_provider as V3_7Provider }

export const LedgerGetRoutes = new Set<string>([
    ...getPaths_v3_6,
    ...getPaths_v3_7,
])

export const LedgerPostRoutes = new Set<string>([
    ...postPaths_v3_6,
    ...postPaths_v3_7,
])

export type RawCommandMap = {
    ExerciseCommand: LedgerCommonSchemas['ExerciseCommand']
    CreateCommand: LedgerCommonSchemas['CreateCommand']
    CreateAndExerciseCommand: LedgerCommonSchemas['CreateAndExerciseCommand']
}

export type WrappedCommand<
    K extends keyof RawCommandMap = keyof RawCommandMap,
> = {
    [P in K]: { [Q in P]: RawCommandMap[P] }
}[K]
