// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { LedgerClient } from '@canton-network/core-ledger-client'
import { SigningProvider } from '@canton-network/core-signing-lib'
import {
    assertConnected,
    AuthTokenProvider,
    resolveAuthIdentityProviderId,
} from '@canton-network/core-wallet-auth'

import { createKernelWallet } from './create-wallet.ts'
import { toSigningDrivers, type UserControllerDeps } from './deps.ts'
import type { Methods } from './rpc-gen/index.ts'
import type {
    CreateWalletParams,
    SetPrimaryWalletParams,
} from './rpc-gen/typings.ts'

export const wallets = ({
    getStore,
    authContext,
    signingDriver,
    notificationService,
}: UserControllerDeps): Pick<
    Methods,
    | 'createWallet'
    | 'listWallets'
    | 'setPrimaryWallet'
    | 'getWallet'
    | 'removeWallet'
    | 'syncWallets'
    | 'isWalletSyncNeeded'
    | 'allocatePartyForWallet'
    | 'listSigningProviders'
> => ({
    createWallet: async (params: CreateWalletParams) => {
        const context = assertConnected(await authContext.load())
        const store = await getStore()
        const network = await store.getCurrentNetwork()

        // TODO(#2498): kernel driver only.
        if (
            params.signingProviderId !== SigningProvider.WALLET_KERNEL ||
            signingDriver.signingProvider !== SigningProvider.WALLET_KERNEL
        ) {
            throw new Error(
                `Signing provider ${params.signingProviderId} not supported`
            )
        }
        if (params.signingAlgorithm && params.signingAlgorithm !== 'ed25519') {
            throw new Error(
                `Signing algorithm ${params.signingAlgorithm} not supported`
            )
        }
        if (!network.adminAuth) {
            throw new Error('No admin auth configured')
        }

        const idp = await store.getIdp(
            resolveAuthIdentityProviderId(
                network.adminAuth,
                network.identityProviderId
            )
        )
        const adminTokenProvider = AuthTokenProvider.fromGatewayConfig(
            idp,
            network.adminAuth
        )
        const ledgerClient = new LedgerClient({
            baseUrl: new URL(network.ledgerApi.baseUrl),
            accessTokenProvider: adminTokenProvider,
        })
        const wallet = await createKernelWallet({
            authContext: context,
            keyName: params.keyName,
            ledgerClient,
            networkId: network.id,
            partyHint: params.partyHint,
            primary: params.primary ?? false,
            signingDriver,
            store,
            synchronizerId: network.synchronizerId,
        })

        notificationService
            .getNotifier(context.userId)
            .emit('accountsChanged', await store.getWallets())

        return { wallet }
    },
    allocatePartyForWallet: async () => {
        throw new Error('Function allocatePartyForWallet not implemented.')
    },
    setPrimaryWallet: async (params: SetPrimaryWalletParams) => {
        const context = assertConnected(await authContext.load())
        const store = await getStore()
        await store.setPrimaryWallet(params.partyId)
        notificationService
            .getNotifier(context.userId)
            .emit('accountsChanged', await store.getWallets())
        return null
    },
    removeWallet: async () => {
        throw new Error('Function removeWallet not implemented.')
    },
    listWallets: async (params: {
        filter?: { signingProviderIds?: string[] }
    }) => {
        const store = await getStore()
        return await store.getWallets(params.filter)
    },
    syncWallets: async () => {
        throw new Error('Function syncWallets not implemented.')
    },
    isWalletSyncNeeded: async () => {
        throw new Error('Function isWalletSyncNeeded not implemented.')
    },
    listSigningProviders: async () => ({
        signingProviders: Object.entries(toSigningDrivers(signingDriver)).map(
            ([id, driver]) => ({ id, label: driver.label })
        ),
    }),
    getWallet: async () => {
        throw new Error('Function getWallet not implemented.')
    },
})
