// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Typography from '@mui/material/Typography'

import { isNotSubmitted } from '@/shared/transfer-errors.ts'

/**
 * Confirms a choice that one token service call makes. An error after
 * which the transaction may have executed leaves only Close.
 */
export function ChoiceDialog({
    title,
    noun,
    outcome,
    label,
    checkFirst,
    isPending,
    error,
    warnings,
    onConfirm,
    onClose,
}: {
    title: string
    /** What the choice is called after "The". */
    noun: string
    outcome: string
    /** The confirm button. */
    label: string
    /** What to check after an unknown outcome, after "Check". */
    checkFirst: string
    isPending: boolean
    error: Error | null
    /** Why the choice can't be made now. Any leaves only Close. */
    warnings: string[]
    onConfirm: () => void
    onClose: () => void
}) {
    const unknownOutcome = error !== null && !isNotSubmitted(error)

    return (
        <Dialog open onClose={isPending ? undefined : onClose}>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent>
                <Typography sx={{ wordBreak: 'break-all' }}>
                    {outcome}
                </Typography>
                {unknownOutcome ? (
                    <Alert severity="warning" sx={{ mt: 2 }}>
                        We couldn't confirm whether the {noun} went through.{' '}
                        {error.message} Check {checkFirst} before you try again.
                    </Alert>
                ) : (
                    error && (
                        <Alert severity="error" sx={{ mt: 2 }}>
                            The {noun} failed: {error.message}
                        </Alert>
                    )
                )}
                {warnings.map((warning) => (
                    <Alert key={warning} severity="warning" sx={{ mt: 2 }}>
                        {warning}
                    </Alert>
                ))}
            </DialogContent>
            <DialogActions>
                {unknownOutcome || warnings.length > 0 ? (
                    <Button onClick={onClose}>Close</Button>
                ) : (
                    <>
                        <Button onClick={onClose} disabled={isPending}>
                            Cancel
                        </Button>
                        <Button
                            variant="contained"
                            onClick={onConfirm}
                            loading={isPending}
                        >
                            {label}
                        </Button>
                    </>
                )}
            </DialogActions>
        </Dialog>
    )
}
