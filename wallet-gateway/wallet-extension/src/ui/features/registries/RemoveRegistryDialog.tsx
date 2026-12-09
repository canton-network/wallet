// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Typography from '@mui/material/Typography'

import { useRemoveRegistry } from './api.ts'

export function RemoveRegistryDialog({
    networkId,
    url,
    onClose,
}: {
    networkId: string
    url: string
    onClose: () => void
}) {
    const remove = useRemoveRegistry()

    return (
        <Dialog open onClose={remove.isPending ? undefined : onClose}>
            <DialogTitle>Remove this registry?</DialogTitle>
            <DialogContent>
                <Typography sx={{ wordBreak: 'break-all' }}>
                    The wallet stops reading {url}. Its assets lose their names
                    and symbols, and you can't transfer them through it. Your
                    holdings stay listed.
                </Typography>
                {remove.isError && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        Couldn't remove the registry. {remove.error.message}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={remove.isPending}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    color="error"
                    loading={remove.isPending}
                    onClick={() =>
                        remove.mutate(
                            { networkId, url },
                            { onSuccess: onClose }
                        )
                    }
                >
                    Remove
                </Button>
            </DialogActions>
        </Dialog>
    )
}
