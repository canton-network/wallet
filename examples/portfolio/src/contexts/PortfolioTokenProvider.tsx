// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    AmuletProvider,
    createPreapprovalPending,
    inMemoryPendingToggleStore,
    TokenProvider,
} from '@canton-network/core-wallet-ui-components/react/token'
import { usePortfolioConfig } from '@contexts/PortfolioConfigContext'
import { useInstruments } from '@hooks/useInstruments'
import {
    useReachableRegistryUrls,
    useRegistryUrls,
} from '@hooks/useRegistryUrls'
import { useWalletSdk } from '@hooks/useWalletSdk'
import { createPortfolioAmuletClient } from '@lib/amulet-client'
import { createPortfolioTokenClient } from '@lib/token-client'
import { useMemo, useState, type ReactNode } from 'react'

export function PortfolioTokenProvider({ children }: { children: ReactNode }) {
    const { sdk, isLoading, error } = useWalletSdk()
    const instruments = useInstruments()
    const registryUrls = useRegistryUrls()
    const { reachableRegistryUrls } = useReachableRegistryUrls()
    const client = useMemo(
        () =>
            sdk &&
            createPortfolioTokenClient({
                sdk,
                registryUrls,
                reachableRegistryUrls,
                instruments,
            }),
        [sdk, registryUrls, reachableRegistryUrls, instruments]
    )
    const {
        amulet: { registry: amuletRegistryUrl },
    } = usePortfolioConfig()
    // Outlives the client, which changes with the instruments.
    const [pending] = useState(() =>
        createPreapprovalPending(inMemoryPendingToggleStore())
    )
    const amuletClient = useMemo(
        () =>
            sdk &&
            createPortfolioAmuletClient({
                sdk,
                amuletRegistryUrl,
                instruments,
                pending,
            }),
        [sdk, amuletRegistryUrl, instruments, pending]
    )
    const clientError = useMemo(
        () => (error ? new Error(error) : null),
        [error]
    )

    return (
        <TokenProvider
            client={client}
            instruments={instruments}
            isLoading={isLoading}
            error={clientError}
        >
            <AmuletProvider client={amuletClient}>{children}</AmuletProvider>
        </TokenProvider>
    )
}
