// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useConnection, useDappSdk } from '@canton-network/dapp-sdk-react'
import * as walletSdk from '@canton-network/wallet-sdk'
import { usePortfolioConfig } from '@contexts/PortfolioConfigContext'
import { useSessionTokenVersion } from '@contexts/SessionTokenContext'
import { globalSynchronizer } from '@lib/synchronizer'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { queryKeys } from './query-keys.ts'
import { useReachableRegistryUrls } from './useRegistryUrls.ts'

const deriveScanApiUrl = (registryUrl: string): URL => {
    const url = new URL(registryUrl)
    url.pathname = '/api/scan'
    url.search = ''
    url.hash = ''
    return url
}

export type ReadyWalletSdk = walletSdk.SDKInterface<'amulet' | 'token'>
export type WalletSdk = ReadyWalletSdk | undefined

export const useWalletSdk = (): {
    sdk: WalletSdk
    isLoading: boolean
    error: string | undefined
    refresh: () => void
} => {
    const dappSdk = useDappSdk()
    const { status, isConnected } = useConnection()
    const sessionTokenVersion = useSessionTokenVersion()
    const { amulet, token } = usePortfolioConfig()
    const { reachableRegistryUrls, isChecking } = useReachableRegistryUrls()
    const sessionToken = status?.session?.accessToken
    const sdkRegistryUrls = useMemo(
        () => [...new Set(reachableRegistryUrls.values())].sort(),
        [reachableRegistryUrls]
    )

    const walletSdkQuery = useQuery({
        queryKey: queryKeys.walletConnection.walletSdk.forConfig({
            tokenVersion: sessionTokenVersion,
            registryUrls: sdkRegistryUrls,
        }),
        enabled: isConnected && !!sessionToken && !isChecking,
        staleTime: Infinity,
        gcTime: 0,
        refetchInterval: false,
        refetchOnWindowFocus: false,
        retry: false,
        queryFn: async (): Promise<ReadyWalletSdk> => {
            if (!sessionToken) {
                throw new Error('Wallet session token is not available')
            }

            const provider = dappSdk.getConnectedProvider()
            if (!provider) {
                throw new Error('Dapp provider is not available')
            }

            const auth = { method: 'static' as const, token: sessionToken }
            return walletSdk.SDK.create({
                ledgerProvider: provider,
                synchronizerId: globalSynchronizer,
                amulet: {
                    validatorUrl: amulet.validatorUrl,
                    scanApiUrl: deriveScanApiUrl(amulet.registry),
                    registryUrl: amulet.registry,
                    auth,
                    registryAuth: 'none',
                },
                token: {
                    validatorUrl: token.validatorUrl,
                    registries: sdkRegistryUrls,
                    auth,
                    registryAuth: 'none',
                },
            })
        },
    })

    return {
        sdk: walletSdkQuery.data,
        isLoading:
            isChecking || walletSdkQuery.isLoading || walletSdkQuery.isFetching,
        error:
            walletSdkQuery.error instanceof Error
                ? walletSdkQuery.error.message
                : walletSdkQuery.error
                  ? JSON.stringify(
                        walletSdkQuery.error,
                        Object.getOwnPropertyNames(walletSdkQuery.error)
                    )
                  : undefined,
        refresh: () => {
            void walletSdkQuery.refetch()
        },
    }
}
