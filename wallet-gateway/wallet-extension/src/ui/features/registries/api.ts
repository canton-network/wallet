// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { tokenQueryKeys } from '@canton-network/core-wallet-ui-components/react/token'
import {
    queryOptions,
    useMutation,
    useQueryClient,
} from '@tanstack/react-query'
import { browser } from 'wxt/browser'

import { queryKeys } from '@/ui/lib/query/keys.ts'
import { getTokenClient } from '@/ui/lib/token-client.ts'

export const registriesQuery = () =>
    queryOptions({
        queryKey: queryKeys.token.registries(),
        queryFn: () => getTokenClient().token.registries.list(),
    })

function useRegistriesMutation<T>(mutationFn: (variables: T) => Promise<void>) {
    const queryClient = useQueryClient()
    return useMutation({
        mutationFn,
        // The registries, their instruments, and the holdings and pending
        // transfers the SDK reads through them all sit under the token keys.
        onSuccess: () =>
            queryClient.invalidateQueries({ queryKey: tokenQueryKeys.all }),
    })
}

/** The network `list` returned, and a registry URL. */
interface RegistryChange {
    networkId: string
    url: string
}

export const useAddRegistry = () =>
    useRegistriesMutation(({ networkId, url }: RegistryChange) =>
        getTokenClient().token.registries.add(networkId, url)
    )

export const useRemoveRegistry = () =>
    useRegistriesMutation(({ networkId, url }: RegistryChange) =>
        getTokenClient().token.registries.remove(networkId, url)
    )

export const useRestoreDefaultRegistries = () =>
    useRegistriesMutation((networkId: string) =>
        getTokenClient().token.registries.restoreDefaults(networkId)
    )

/**
 * Asks the user to let the wallet reach the registry's host. Call it
 * before any `await` in a click handler: Chrome only shows the prompt
 * during a user gesture. Rejects when the host isn't one the extension
 * may ask for.
 */
export function requestRegistryAccess(url: string): Promise<boolean> {
    const { protocol, hostname } = new URL(url)
    return browser.permissions.request({
        origins: [`${protocol}//${hostname}/*`],
    })
}
