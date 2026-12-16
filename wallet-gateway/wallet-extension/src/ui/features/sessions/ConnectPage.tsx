// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    LoginForm,
    type LoginConnectEvent,
} from '@canton-network/core-wallet-ui-components/react'
import type { PublicNetwork } from '@canton-network/core-wallet-user-rpc-client'
import Alert from '@mui/material/Alert'
import Stack from '@mui/material/Stack'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { AuthErrorName } from '@/shared/auth-protocol.ts'
import { ButtonLink } from '@/ui/components/ButtonLink.tsx'
import { networksQuery, idpsQuery } from '@/ui/features/networks/index.ts'

import { useConnect } from './api.ts'

/** The auth methods `auth.connect` supports so far. */
const SUPPORTED_AUTH_METHODS = new Set(['authorization_code', 'self_signed'])

export function ConnectPage() {
    const navigate = useNavigate()
    const networks = useQuery(networksQuery())
    const idps = useQuery(idpsQuery())
    const connect = useConnect()

    function handleSubmit(event: LoginConnectEvent) {
        event.preventDefault()
        if (event.selectedNetwork.id === '' || connect.isPending) return
        connect.mutate(
            {
                networkId: event.selectedNetwork.id,
                clientId: event.clientId,
                clientSecret: event.clientSecret,
            },
            {
                onSuccess: () => void navigate({ to: '/' }),
            }
        )
    }

    const loginNetworks = networks.data?.filter((network: PublicNetwork) =>
        SUPPORTED_AUTH_METHODS.has(network.authMethod)
    )

    return (
        <Stack>
            {connect.isError && (
                <Alert severity="error">
                    {connectErrorMessage(connect.error)}
                </Alert>
            )}
            <LoginForm
                displayTopBar={false}
                displayTitle={false}
                networks={loginNetworks ?? []}
                idps={idps.data ?? []}
                loading={networks.isPending || idps.isPending}
                connecting={connect.isPending}
                onLoginConnect={handleSubmit}
                style={{ minHeight: '100%' }}
            />
            <ButtonLink
                to="/networks"
                size="small"
                sx={{ alignSelf: 'center' }}
            >
                Manage networks
            </ButtonLink>
        </Stack>
    )
}

function connectErrorMessage(error: Error): string {
    switch (error.name) {
        case AuthErrorName.SignInFailed:
            return 'Sign-in was cancelled or failed. Try again.'
        case AuthErrorName.InvalidCredentials:
            return 'The client secret is wrong.'
        case AuthErrorName.UnsupportedAuthMethod:
            return "This network's sign-in method isn't supported yet."
        default:
            return "Couldn't connect to the network. Try again."
    }
}
