// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import { useAmuletClient } from './AmuletContext.ts'
import { tokenQueryKeys } from './query-keys.ts'

/** Whether scan says the network is a DevNet, read once per network. */
export function useIsDevNet(): UseQueryResult<boolean> {
    const client = useAmuletClient()
    return useQuery({
        queryKey: tokenQueryKeys.amulet.isDevNet(),
        queryFn: () => {
            if (!client) throw new Error('The Amulet client is not ready')
            return client.amulet.isDevNet()
        },
        enabled: !!client,
        staleTime: Infinity,
    })
}
