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

import { requestRegistryAccess, useAddRegistry } from './api.ts'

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
    const busy = add.isPending || requesting
    const unreachable = add.isError && isRegistryUnreachable(add.error)

    const submit = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault()
        setAccessError(undefined)
        add.mutate({ networkId, url }, { onSuccess: onClose })
    }

    // The prompt needs this click: after `add`'s await, the first click no
    // longer counts as a user gesture.
    const allowAndRetry = () => {
        setAccessError(undefined)
        setRequesting(true)
        requestRegistryAccess(url)
            .then(
                (granted) => {
                    if (granted) {
                        add.mutate({ networkId, url }, { onSuccess: onClose })
                    } else {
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
                        The wallet couldn't reach the registry. It may need your
                        permission to access the host. {add.error.message}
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
                {unreachable ? (
                    <Button
                        variant="contained"
                        loading={busy}
                        onClick={allowAndRetry}
                    >
                        Allow access and retry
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
