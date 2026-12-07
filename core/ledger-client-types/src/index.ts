// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export type * as v3_7 from './generated-clients/openapi-3.7.6.ts'
export type * as v3_8 from './generated-clients/openapi-3.8.0.ts'
export * as v3_7_async from './generated-clients/asyncapi-3.7.6.ts'
export * as v3_8_async from './generated-clients/asyncapi-3.8.0.ts'
import * as asyncapi_v3_7 from './generated-clients/asyncapi-3.7.6.ts'
import * as asyncapi_v3_8 from './generated-clients/asyncapi-3.8.0.ts'
import {
    getPaths as getPaths_v3_7,
    postPaths as postPaths_v3_7,
} from './generated-clients/openapi-3.7.6-paths.ts'
import type * as V3_7_provider from './generated-clients/openapi-3.7.6-provider-types.ts'
import type * as openapi_v3_7 from './generated-clients/openapi-3.7.6.ts'
import {
    getPaths as getPaths_v3_8,
    postPaths as postPaths_v3_8,
} from './generated-clients/openapi-3.8.0-paths.ts'
import type * as V3_8_provider from './generated-clients/openapi-3.8.0-provider-types.ts'
import type * as openapi_v3_8 from './generated-clients/openapi-3.8.0.ts'

export * from './utils.ts'

export const supportedLedgerApiVersions = ['3.7', '3.8'] as const
export type LedgerApiVersion = (typeof supportedLedgerApiVersions)[number]

export const supportedAsyncApiVersions = ['3.7', '3.8'] as const
export type AsyncApiVersion = (typeof supportedAsyncApiVersions)[number]

export const asyncApiByVersion = {
    '3.7': asyncapi_v3_7,
    '3.8': asyncapi_v3_8,
} as const

export type LedgerSchemasByVersion = {
    '3.7': openapi_v3_7.components['schemas']
    '3.8': openapi_v3_8.components['schemas']
}

export type LedgerPathsByVersion = {
    '3.7': openapi_v3_7.paths
    '3.8': openapi_v3_8.paths
}

// Includes keys from both types and unions values for shared keys
type Union<A, B> = {
    [K in keyof A | keyof B]:
        | (K extends keyof A ? A[K] : never)
        | (K extends keyof B ? B[K] : never)
}

export type LedgerCommonSchemas = Union<
    LedgerSchemasByVersion['3.7'],
    LedgerSchemasByVersion['3.8']
>

export type LedgerCommonPaths = Union<
    LedgerPathsByVersion['3.7'],
    LedgerPathsByVersion['3.8']
>

export type AsyncChannelsByVersion = {
    '3.7': typeof asyncapi_v3_7.CHANNELS
    '3.8': typeof asyncapi_v3_8.CHANNELS
}

export type AsyncCommonChannels = Union<
    AsyncChannelsByVersion['3.7'],
    AsyncChannelsByVersion['3.8']
>

export type LedgerTypes = V3_7_provider.LedgerTypes | V3_8_provider.LedgerTypes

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

export type * as Provider from './generated-clients/openapi-3.8.0-provider-types.ts'
export type { V3_7_provider as V3_7Provider }
export type { V3_8_provider as V3_8Provider }

export const LedgerGetRoutes = new Set<string>([
    ...getPaths_v3_7,
    ...getPaths_v3_8,
])

export const LedgerPostRoutes = new Set<string>([
    ...postPaths_v3_7,
    ...postPaths_v3_8,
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
