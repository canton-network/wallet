// Copyright (c) 2025 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    refreshTransactionHistory,
    tokenQueryKeys,
} from '@canton-network/core-wallet-ui-components/react/token'
import { WalletConnectAdapter } from '@canton-network/dapp-sdk'
import {
    DappProvider,
    useConnection,
    useTxChanged,
} from '@canton-network/dapp-sdk-react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { queryKeys } from '../hooks/query-keys.ts'
import { SessionTokenContext } from './SessionTokenContext.tsx'

const wcProjectId = import.meta.env.VITE_WC_PROJECT_ID as string
const additionalAdapters = wcProjectId
    ? [WalletConnectAdapter.create({ projectId: wcProjectId })]
    : []

/**
 * Clears the cached wallet data when a session ends, refreshes token data
 * after a transaction executes, and counts session tokens.
 */
const WalletSession: React.FC<{ children: React.ReactNode }> = ({
    children,
}) => {
    const queryClient = useQueryClient()
    const { status, isConnected } = useConnection()

    const token = isConnected ? status?.session?.accessToken : undefined
    const [session, setSession] = useState({ token, version: 0 })
    if (token !== session.token) {
        setSession({
            token,
            version: token ? session.version + 1 : session.version,
        })
    }

    useEffect(() => {
        if (!isConnected) {
            queryClient.removeQueries({
                queryKey: queryKeys.walletConnection.all,
            })
            queryClient.removeQueries({ queryKey: tokenQueryKeys.all })
        }
    }, [isConnected, queryClient])

    useTxChanged((event) => {
        if (event.status !== 'executed') return
        void (async () => {
            await queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.pendingTransfers.all,
            })
            await queryClient.invalidateQueries({
                queryKey: tokenQueryKeys.holdings.all,
            })
            await refreshTransactionHistory(queryClient)
        })()
    })

    return (
        <SessionTokenContext value={session.version}>
            {children}
        </SessionTokenContext>
    )
}

export const ConnectionProvider: React.FC<{ children: React.ReactNode }> = ({
    children,
}) => (
    <DappProvider options={{ additionalAdapters }}>
        <WalletSession>{children}</WalletSession>
    </DappProvider>
)
