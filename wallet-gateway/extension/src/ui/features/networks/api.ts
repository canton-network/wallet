// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { tokenQueryKeys } from '@canton-network/core-wallet-ui-components/react/token'
import type { Idp, Network } from '@canton-network/core-wallet-user-rpc-client'
import {
    queryOptions,
    useMutation,
    useQueryClient,
} from '@tanstack/react-query'

import { useConnectedSession } from '@/ui/features/sessions/api.ts'
import { queryKeys } from '@/ui/lib/query/keys.ts'
import { getUserClient } from '@/ui/lib/user-client.ts'

/** The configured networks. */
export const networksQuery = () =>
    queryOptions({
        queryKey: queryKeys.networks.list(),
        queryFn: async () =>
            (await getUserClient().request({ method: 'listNetworks' }))
                .networks,
    })

/** One network, with its auth settings and their secrets. */
export const networkQuery = (networkId: string) =>
    queryOptions({
        queryKey: queryKeys.networks.detail(networkId),
        queryFn: async () =>
            (
                await getUserClient().request({
                    method: 'getNetwork',
                    params: { networkId },
                })
            ).network,
    })

export const idpsQuery = () =>
    queryOptions({
        queryKey: queryKeys.idps.list(),
        queryFn: async () =>
            (await getUserClient().request({ method: 'listIdps' })).idps,
    })

/** Whether the network logs in, or gets a client_credentials token, through `idpId`. */
const usesIdp = (network: Network, idpId: string) =>
    network.identityProviderId === idpId ||
    [network.auth, network.adminAuth, network.serviceAccountAuth].some(
        (auth) =>
            auth?.method === 'client_credentials' &&
            auth.identityProviderId === idpId
    )

/** The names of the networks that use the IdP, which block deleting it. */
export const idpUsersQuery = (idpId: string) =>
    queryOptions({
        queryKey: queryKeys.networks.usingIdp(idpId),
        queryFn: async () => {
            const client = getUserClient()
            const { networks } = await client.request({
                method: 'listNetworks',
            })
            // listNetworks leaves out the auth, which can name other IdPs.
            const details = await Promise.all(
                networks.map(
                    async ({ id }) =>
                        (
                            await client.request({
                                method: 'getNetwork',
                                params: { networkId: id },
                            })
                        ).network
                )
            )
            return details
                .filter((network) => usesIdp(network, idpId))
                .map((network) => network.name)
        },
    })

function useSettingsMutation<T>(
    mutationFn: (variables: T) => Promise<unknown>,
    /** The network a change applies to, if any. */
    networkOf?: (variables: T) => string
) {
    const queryClient = useQueryClient()
    const connectedNetworkId = useConnectedSession()?.network.id
    return useMutation({
        mutationFn,
        // A change to the connected network can sign the user out, so the
        // sessions are read again too. Not awaited, so the page moves on once
        // the write is saved: after a sign-out the session list fails, and
        // its retry would hold the page back.
        onSuccess: (_data, variables) => {
            // The connected network's ledger may have changed, and some
            // token data, such as the history, is never refetched.
            const networkId = networkOf?.(variables)
            if (networkId !== undefined && networkId === connectedNetworkId) {
                queryClient.removeQueries({ queryKey: queryKeys.wallets.all })
                queryClient.removeQueries({ queryKey: tokenQueryKeys.all })
            }
            for (const queryKey of [
                queryKeys.networks.all,
                queryKeys.idps.all,
                queryKeys.sessions.all,
            ]) {
                void queryClient.invalidateQueries({ queryKey })
            }
        },
    })
}

/** Adds the network, or replaces the one with its ID. */
export const useSaveNetwork = () =>
    useSettingsMutation(
        (network: Network) =>
            getUserClient().request({
                method: 'addNetwork',
                params: { network },
            }),
        (network) => network.id
    )

export const useDeleteNetwork = () =>
    useSettingsMutation(
        (networkId: string) =>
            getUserClient().request({
                method: 'removeNetwork',
                params: { networkName: networkId },
            }),
        (networkId) => networkId
    )

/** Adds the IdP, or replaces the one with its ID. */
export const useSaveIdp = () =>
    useSettingsMutation((idp: Idp) =>
        getUserClient().request({ method: 'addIdp', params: { idp } })
    )

export const useDeleteIdp = () =>
    useSettingsMutation((identityProviderId: string) =>
        getUserClient().request({
            method: 'removeIdp',
            params: { identityProviderId },
        })
    )
