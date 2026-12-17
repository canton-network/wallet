// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { isInsecureRegistryUrl } from '@canton-network/core-wallet-ui-components/react/token'
import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import TextField from '@mui/material/TextField'
import { type SubmitEvent, useState } from 'react'

import { isRegistryUnreachable } from '@/shared/registry-errors.ts'

import {
    hasRegistryAccess,
    requestRegistryAccess,
    useAddRegistry,
} from './api.ts'

const messageOf = (error: unknown) =>
    error instanceof Error ? error.message : String(error)

export function AddRegistryDialog({
    networkId,
    onClose,
}: {
    networkId: string
    onClose: () => void
}) {
    const add = useAddRegistry()
    const [url, setUrl] = useState('')
    const [accessError, setAccessError] = useState<string>()
    const [requesting, setRequesting] = useState(false)
    // After an unreachable registry: whether the wallet lacks access to the
    // host. With access, asking again would change nothing.
    const [needsAccess, setNeedsAccess] = useState<boolean>()
    // Why the wallet couldn't check its access to the host.
    const [lookupError, setLookupError] = useState<string>()
    const busy = add.isPending || requesting
    const unreachable = add.isError && isRegistryUnreachable(add.error)

    const send = () => {
        setAccessError(undefined)
        setNeedsAccess(undefined)
        setLookupError(undefined)
        add.mutate(
            { networkId, url },
            {
                onSuccess: onClose,
                onError: (error) => {
                    if (!isRegistryUnreachable(error)) return
                    hasRegistryAccess(url).then(
                        (granted) => setNeedsAccess(!granted),
                        (lookup: unknown) => {
                            setLookupError(messageOf(lookup))
                            setNeedsAccess(false)
                        }
                    )
                },
            }
        )
    }

    const submit = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault()
        send()
    }

    // The prompt needs this click: after `add`'s await, the first click no
    // longer counts as a user gesture.
    const allowAndRetry = () => {
        setAccessError(undefined)
        setRequesting(true)
        requestRegistryAccess(url)
            .then(
                (granted) => {
                    if (granted) send()
                    else {
                        setAccessError(
                            "You didn't allow access, so the registry wasn't added."
                        )
                    }
                },
                (error: unknown) =>
                    setAccessError(
                        `The wallet can't ask for access to this host, so the registry wasn't added. ${messageOf(error)}`
                    )
            )
            .finally(() => setRequesting(false))
    }

    return (
        <Dialog
            open
            fullWidth
            onClose={busy ? undefined : onClose}
            slotProps={{ paper: { component: 'form', onSubmit: submit } }}
        >
            <DialogTitle>Add registry</DialogTitle>
            <DialogContent>
                <TextField
                    autoFocus
                    fullWidth
                    margin="dense"
                    label="Registry URL"
                    placeholder="https://registry.example.com"
                    value={url}
                    disabled={busy}
                    onChange={(event) => {
                        setUrl(event.target.value)
                        setAccessError(undefined)
                        setNeedsAccess(undefined)
                        setLookupError(undefined)
                        add.reset()
                    }}
                />
                {isInsecureRegistryUrl(url) && (
                    <Alert severity="warning" sx={{ mt: 2 }}>
                        This registry uses plain HTTP, so a network attacker can
                        change its answers. Use HTTPS where you can.
                    </Alert>
                )}
                {accessError ? (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {accessError}
                    </Alert>
                ) : unreachable ? (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {add.error.message}.{' '}
                        {lookupError
                            ? `The wallet couldn't check its access to this host: ${lookupError}`
                            : needsAccess
                              ? 'The wallet may need your permission to access this host.'
                              : 'Check the URL, or retry once the registry is up.'}
                    </Alert>
                ) : (
                    add.isError && (
                        <Alert severity="error" sx={{ mt: 2 }}>
                            {add.error.message}
                        </Alert>
                    )
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>
                    Cancel
                </Button>
                {unreachable && needsAccess ? (
                    <Button
                        variant="contained"
                        loading={busy}
                        onClick={allowAndRetry}
                    >
                        Allow access and retry
                    </Button>
                ) : unreachable ? (
                    <Button
                        variant="contained"
                        loading={busy}
                        disabled={needsAccess === undefined}
                        onClick={send}
                    >
                        Retry
                    </Button>
                ) : (
                    <Button
                        type="submit"
                        variant="contained"
                        loading={busy}
                        disabled={url.trim() === ''}
                    >
                        Add
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    )
}
