// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { queryOptions } from '@tanstack/react-query'

import { logger as reactLogger } from '../logger.ts'
import type { TokenClient } from './client.ts'
import { mergeHoldings, toOwnedHoldings } from './holdings.ts'
import { tokenQueryKeys } from './query-keys.ts'

const logger = reactLogger.getChild('token')

export const holdingsQueryOptions = ({
    client,
    partyId,
}: {
    client: TokenClient | undefined
    partyId: string | undefined
}) =>
    queryOptions({
        queryKey: tokenQueryKeys.holdings.forParty(partyId),
        enabled: !!partyId && !!client,
        queryFn: async () => {
            if (!partyId || !client) {
                throw new Error('Token client and party are required')
            }

            const [v1, v2] = await Promise.all([
                client.token.v1.utxos.list({
                    partyId,
                    includeLocked: true,
                }),
                client.token.v2.utxos
                    .list({
                        partyId,
                        includeLocked: true,
                    })
                    .catch((error: unknown) => {
                        logger.warn(
                            'V2 holdings unavailable, showing V1 only: {error}',
                            { error }
                        )
                        return []
                    }),
            ])

            return toOwnedHoldings(mergeHoldings(v1, v2), partyId)
        },
    })

export const pendingTransfersQueryOptions = ({
    client,
    partyId,
}: {
    client: TokenClient | undefined
    partyId: string | undefined
}) =>
    queryOptions({
        queryKey: tokenQueryKeys.pendingTransfers.forVersion(partyId, 'v1'),
        enabled: !!partyId && !!client,
        queryFn: async () => {
            if (!partyId || !client) {
                throw new Error('Token client and party are required')
            }
            return client.token.v1.transfer.pending(partyId)
        },
    })

export const pendingTransfersV2QueryOptions = ({
    client,
    partyId,
}: {
    client: TokenClient | undefined
    partyId: string | undefined
}) =>
    queryOptions({
        queryKey: tokenQueryKeys.pendingTransfers.forVersion(partyId, 'v2'),
        enabled: !!partyId && !!client,
        queryFn: async () => {
            if (!partyId || !client) {
                throw new Error('Token client and party are required')
            }
            return client.token.v2.transfer.pending(partyId)
        },
    })

export const allocationRequestsQueryOptions = ({
    client,
    partyId,
}: {
    client: TokenClient | undefined
    partyId: string | undefined
}) =>
    queryOptions({
        queryKey: tokenQueryKeys.allocations.forKind(partyId, 'v1Requests'),
        enabled: !!partyId && !!client,
        queryFn: async () => {
            if (!partyId || !client) {
                throw new Error('Token client and party are required')
            }
            return client.token.v1.allocation.request.pending(partyId)
        },
    })

export const allocationsQueryOptions = ({
    client,
    partyId,
}: {
    client: TokenClient | undefined
    partyId: string | undefined
}) =>
    queryOptions({
        queryKey: tokenQueryKeys.allocations.forKind(partyId, 'v1Allocations'),
        enabled: !!partyId && !!client,
        queryFn: async () => {
            if (!partyId || !client) {
                throw new Error('Token client and party are required')
            }
            return client.token.v1.allocation.pending(partyId)
        },
    })
