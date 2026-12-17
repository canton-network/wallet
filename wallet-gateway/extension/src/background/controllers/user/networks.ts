// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { idpSchema } from '@canton-network/core-wallet-auth'
import { type Network, networkSchema } from '@canton-network/core-wallet-store'

import type { UserControllerDeps } from './deps.ts'
import type { Methods } from './rpc-gen/index.ts'
import type {
    Auth,
    Network as ApiNetwork,
    PublicNetwork,
} from './rpc-gen/typings.ts'
import { sessions } from './sessions.ts'

function toAuthDto(auth: Auth): ApiNetwork['auth'] {
    switch (auth.method) {
        case 'authorization_code':
            return {
                method: auth.method,
                audience: auth.audience,
                scope: auth.scope,
                clientId: auth.clientId,
            }
        case 'client_credentials':
            return {
                method: auth.method,
                ...(auth.identityProviderId
                    ? { identityProviderId: auth.identityProviderId }
                    : {}),
                audience: auth.audience,
                scope: auth.scope,
                clientId: auth.clientId,
                clientSecret: auth.clientSecret,
            }
        case 'self_signed':
            return {
                method: auth.method,
                audience: auth.audience,
                scope: auth.scope,
                clientId: auth.clientId,
                clientSecret: auth.clientSecret,
                issuer: auth.issuer,
            }
        case 'self_issued':
            return {
                method: auth.method,
                audience: auth.audience,
                scope: auth.scope,
            }
    }
}

export function toNetworkDto(network: Network): ApiNetwork {
    return {
        id: network.id,
        name: network.name,
        description: network.description,
        synchronizerId: network.synchronizerId,
        identityProviderId: network.identityProviderId,
        ledgerApi: network.ledgerApi.baseUrl,
        auth: toAuthDto(network.auth),
        ...(network.adminAuth
            ? { adminAuth: toAuthDto(network.adminAuth) }
            : {}),
        ...(network.serviceAccountAuth
            ? { serviceAccountAuth: toAuthDto(network.serviceAccountAuth) }
            : {}),
    }
}

function toPublicNetwork(network: Network): PublicNetwork {
    const auth = network.auth

    return {
        id: network.id,
        name: network.name,
        description: network.description,
        synchronizerId: network.synchronizerId,
        identityProviderId: network.identityProviderId,
        ledgerApi: network.ledgerApi.baseUrl,
        authMethod: auth.method,
        ...(auth.method !== 'client_credentials' && {
            ...('clientId' in auth ? { clientId: auth.clientId } : {}),
            scope: auth.scope,
            audience: auth.audience,
        }),
    }
}

/** The user API's network, in the form the store keeps. */
function toStoreNetwork(network: ApiNetwork): Network {
    return networkSchema.parse({
        ...network,
        ledgerApi: { baseUrl: network.ledgerApi },
    })
}

export const networks = (
    deps: UserControllerDeps
): Pick<
    Methods,
    | 'listNetworks'
    | 'getNetwork'
    | 'addNetwork'
    | 'removeNetwork'
    | 'listIdps'
    | 'addIdp'
    | 'removeIdp'
    | 'selfSignedAccessToken'
    | 'getUser'
    | 'getServerStatus'
> => {
    const { getStore, authContext, forgetNetworkSettings } = deps

    /** Whether the signed-in user's session is on the network. */
    async function isConnectedTo(networkId: string): Promise<boolean> {
        const context = await authContext.load()
        if (!context) return false
        const store = await getStore()
        const session = await store.getSession(context.accessToken)
        return session?.network === networkId
    }

    // Unlike the remote, a session on a deleted network, or on a network
    // of another IdP, would still count as connected, with every call
    // failing. So these changes sign the user out.
    const signOut = () => sessions(deps).removeSession()

    return {
        // A network or IdP saved with an existing ID replaces it, as in the
        // remote.
        addNetwork: async ({ network }) => {
            const saved = toStoreNetwork(network)
            await (await getStore()).saveNetwork(saved)
            const context = await authContext.load()
            if (
                context &&
                context.identityProviderId !== saved.identityProviderId &&
                (await isConnectedTo(saved.id))
            ) {
                await signOut()
            }
            return null
        },
        removeNetwork: async ({ networkName: networkId }) => {
            const connected = await isConnectedTo(networkId)
            await (await getStore()).deleteNetwork(networkId)
            // Before the cleanup, so a failed cleanup can't leave the
            // session on a deleted network.
            if (connected) await signOut()
            await forgetNetworkSettings(networkId)
            return null
        },
        listNetworks: async () => {
            const store = await getStore()
            const networks = await store.listNetworks()
            return { networks: networks.map(toPublicNetwork) }
        },
        getNetwork: async ({ networkId }) => {
            const store = await getStore()
            return { network: toNetworkDto(await store.getNetwork(networkId)) }
        },
        selfSignedAccessToken: async () => {
            throw new Error('Function selfSignedAccessToken not implemented.')
        },
        addIdp: async ({ idp }) => {
            await (await getStore()).saveIdp(idpSchema.parse(idp))
            return null
        },
        removeIdp: async ({ identityProviderId }) => {
            await (await getStore()).deleteIdp(identityProviderId)
            return null
        },
        listIdps: async () => {
            const store = await getStore()
            return { idps: await store.listIdps() }
        },
        getUser: async () => {
            throw new Error('Function getUser not implemented.')
        },
        getServerStatus: async () => {
            throw new Error('Function getServerStatus not implemented.')
        },
    }
}
