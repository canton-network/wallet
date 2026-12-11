// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    BackLink,
    IdpForm,
    PageHeader,
    useToast,
} from '@canton-network/core-wallet-ui-components/react'
import type { Idp } from '@canton-network/core-wallet-user-rpc-client'
import Alert from '@mui/material/Alert'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { PageLoader } from '@/ui/components/feedback.tsx'
import { requestHostAccess } from '@/ui/lib/host-access.ts'

import { accessErrorMessage } from './access-error.ts'
import { idpsQuery, idpUsersQuery, useDeleteIdp, useSaveIdp } from './api.ts'

/** Adds an IdP, or edits the one with `idpId`. */
export function IdpEditPage({ idpId }: { idpId?: string }) {
    const navigate = useNavigate()
    const { showToast } = useToast()
    const idps = useQuery(idpsQuery())
    const users = useQuery({
        ...idpUsersQuery(idpId ?? ''),
        enabled: idpId !== undefined,
    })
    const save = useSaveIdp()
    const remove = useDeleteIdp()
    const [formError, setFormError] = useState<string>()
    const editing = idpId !== undefined
    const idp = editing
        ? idps.data?.find((candidate) => candidate.id === idpId)
        : undefined

    const goBack = () => void navigate({ to: '/idps' })

    const onSave = (saved: Idp) => {
        if (save.isPending) return
        setFormError(undefined)
        // Saving replaces an identity provider with the same ID.
        if (!editing && idps.data?.some(({ id }) => id === saved.id)) {
            setFormError(
                `An identity provider with the ID "${saved.id}" already exists.`
            )
            return
        }
        // Before any await, so the prompt still counts as a user gesture.
        requestHostAccess(saved.type === 'oauth' ? [saved.configUrl] : []).then(
            (granted) => {
                if (!granted) {
                    setFormError(accessErrorMessage('identity provider'))
                    return
                }
                save.mutate(saved, {
                    onSuccess: () => {
                        showToast({
                            title: 'Identity provider saved',
                            message: saved.id,
                            type: 'success',
                        })
                        goBack()
                    },
                })
            },
            (error: unknown) =>
                setFormError(accessErrorMessage('identity provider', error))
        )
    }

    const onDelete = (deleted: Idp) => {
        if (remove.isPending) return
        remove.mutate(deleted.id, {
            onSuccess: () => {
                showToast({
                    title: 'Identity provider deleted',
                    message: deleted.id,
                    type: 'success',
                })
                goBack()
            },
        })
    }

    const error = formError ?? (save.error ?? remove.error)?.message

    return (
        <>
            <PageHeader
                heading={
                    editing ? 'Edit identity provider' : 'Add identity provider'
                }
            >
                <BackLink label="Back to identity providers" onClick={goBack} />
            </PageHeader>

            {idps.isError ? (
                <Alert severity="error">
                    Couldn't load the identity providers. {idps.error.message}
                </Alert>
            ) : idps.isPending ? (
                <PageLoader />
            ) : editing && !idp ? (
                <Alert severity="warning">
                    This identity provider doesn't exist.
                </Alert>
            ) : (
                <>
                    {error && (
                        <Alert severity="error" sx={{ mb: 2 }}>
                            {error}
                        </Alert>
                    )}
                    <IdpForm
                        mode={idp ? 'review' : 'add'}
                        {...(idp && { idp })}
                        loading={save.isPending || remove.isPending}
                        usedByNetworks={users.data ?? []}
                        onIdpFormSave={(event) => onSave(event.idp)}
                        onIdpFormCancel={goBack}
                        onIdpFormDelete={(event) => onDelete(event.idp)}
                    />
                </>
            )}
        </>
    )
}
