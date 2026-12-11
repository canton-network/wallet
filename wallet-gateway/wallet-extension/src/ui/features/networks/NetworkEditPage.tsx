// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { docsUrl } from '@canton-network/core-wallet-ui-components/logic'
import {
    BackLink,
    NetworkForm,
    PageHeader,
    useToast,
} from '@canton-network/core-wallet-ui-components/react'
import type { Idp, Network } from '@canton-network/core-wallet-user-rpc-client'
import Alert from '@mui/material/Alert'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { PageLoader } from '@/ui/components/feedback.tsx'
import { useConnectedSession } from '@/ui/features/sessions/index.ts'
import { requestHostAccess } from '@/ui/lib/host-access.ts'

import { accessErrorMessage } from './access-error.ts'
import {
    idpsQuery,
    networkQuery,
    useDeleteNetwork,
    useSaveNetwork,
} from './api.ts'

const NETWORKS_DOCS = 'docs/wallet-gateway/operate/networks-and-identity.mdx'

const DOCS_URLS = {
    auth: docsUrl(NETWORKS_DOCS, 'authentication-methods'),
    adminAuth: docsUrl(NETWORKS_DOCS, 'auth-vs-adminauth'),
    serviceAccountAuth: docsUrl(
        NETWORKS_DOCS,
        'service-account-automation-serviceaccountauth'
    ),
}

/** Adds a network, or edits the one with `networkId`. */
export function NetworkEditPage({ networkId }: { networkId?: string }) {
    const idps = useQuery(idpsQuery())
    const network = useQuery({
        ...networkQuery(networkId ?? ''),
        enabled: networkId !== undefined,
    })
    const heading = networkId === undefined ? 'Add network' : 'Edit network'

    const error = idps.error ?? (networkId === undefined ? null : network.error)
    if (error) {
        return (
            <Page heading={heading}>
                <Alert severity="error">
                    Couldn't load the network. {error.message}
                </Alert>
            </Page>
        )
    }
    const loading =
        idps.data === undefined ||
        (networkId !== undefined && network.data === undefined)
    return (
        <Page heading={heading}>
            {loading ? (
                <PageLoader />
            ) : (
                <NetworkEditor
                    // A new form for each network, so its draft starts from it.
                    key={networkId ?? ''}
                    saved={network.data}
                    idps={idps.data}
                />
            )}
        </Page>
    )
}

function Page({
    heading,
    children,
}: {
    heading: string
    children: React.ReactNode
}) {
    const navigate = useNavigate()
    return (
        <>
            <PageHeader heading={heading}>
                <BackLink
                    label="Back to networks"
                    onClick={() => void navigate({ to: '/networks' })}
                />
            </PageHeader>
            {children}
        </>
    )
}

function NetworkEditor({
    saved,
    idps,
}: {
    /** The network to edit, or nothing to add one. */
    saved: Network | undefined
    idps: Idp[]
}) {
    const navigate = useNavigate()
    const { showToast } = useToast()
    const session = useConnectedSession()
    const save = useSaveNetwork()
    const remove = useDeleteNetwork()
    const [accessError, setAccessError] = useState<string>()
    // The form edits the network it's given in place, so it gets a copy.
    const [draft] = useState(() => saved && structuredClone(saved))
    const connected = saved !== undefined && session?.network.id === saved.id

    const goBack = () => void navigate({ to: '/networks' })

    const onSave = (network: Network) => {
        if (save.isPending) return
        setAccessError(undefined)
        // The background signs the user out when the connected network
        // moves to another identity provider.
        const signsOut =
            connected && session.idp.id !== network.identityProviderId
        // Before any await, so the prompt still counts as a user gesture.
        requestHostAccess([network.ledgerApi]).then(
            (granted) => {
                if (!granted) {
                    setAccessError(accessErrorMessage('network'))
                    return
                }
                save.mutate(network, {
                    onSuccess: () => {
                        showToast({
                            title: 'Network saved',
                            message: signsOut
                                ? 'You were signed out, because its identity provider changed.'
                                : network.name,
                            type: 'success',
                        })
                        goBack()
                    },
                })
            },
            (error: unknown) =>
                setAccessError(accessErrorMessage('network', error))
        )
    }

    const onDelete = (network: Network) => {
        if (remove.isPending) return
        remove.mutate(network.id, {
            onSuccess: () => {
                showToast({
                    title: 'Network deleted',
                    message: connected ? 'You were signed out.' : network.name,
                    type: 'success',
                })
                goBack()
            },
        })
    }

    const error = accessError ?? (save.error ?? remove.error)?.message

    return (
        <>
            {error && (
                <Alert severity="error" sx={{ mb: 2 }}>
                    {error}
                </Alert>
            )}
            <NetworkForm
                mode={draft ? 'review' : 'add'}
                {...(draft && { network: draft })}
                idps={idps}
                docsUrls={DOCS_URLS}
                deleteDescription={
                    connected
                        ? "You're connected to this network, so deleting it also signs you out. You can't undo this."
                        : "You can't undo this."
                }
                onNetworkEditSave={(event) => onSave(event.network)}
                onNetworkEditCancel={goBack}
                onNetworkDelete={(event) => onDelete(event.network)}
            />
        </>
    )
}
