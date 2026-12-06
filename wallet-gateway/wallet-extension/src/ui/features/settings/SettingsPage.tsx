// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    formatInstrumentName,
    isAmuletId,
    useIsDevNet,
    usePreapprovalRows,
    usePreapprovalStatuses,
    tapAmountError,
    useTap,
    useTogglePreapproval,
    type PreapprovalRow,
    type PreapprovalRowState,
} from '@canton-network/core-wallet-ui-components/react/token'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Divider from '@mui/material/Divider'
import InputAdornment from '@mui/material/InputAdornment'
import Stack from '@mui/material/Stack'
import Switch from '@mui/material/Switch'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import { useState, type SubmitEvent } from 'react'

import { isNotSubmitted } from '@/shared/transfer-errors.ts'
import { PageLoader } from '@/ui/components/feedback.tsx'
import { PartyPage } from '@/ui/components/PartyPage.tsx'
import { tokenInstrumentsQuery } from '@/ui/features/assets/index.ts'

const DEFAULT_TAP_AMOUNT = '100'

const STATUS_LABEL = {
    checking: 'Checking…',
    enabled: 'Enabled',
    disabled: 'Disabled',
    updating: 'Updating…',
    'not-visible': 'Not visible yet',
} as const satisfies Record<
    Exclude<PreapprovalRowState['state'], 'error'>,
    string
>

export function SettingsPage() {
    return (
        <PartyPage heading="Settings">
            {(partyId) => (
                <>
                    <PreapprovalsSection partyId={partyId} />
                    <DevNetTapSection partyId={partyId} />
                </>
            )}
        </PartyPage>
    )
}

function PreapprovalsSection({ partyId }: { partyId: string }) {
    const instruments = useQuery(tokenInstrumentsQuery())
    const { rows, amuletRegistryUrl, isLoading, error } = usePreapprovalRows()
    const statuses = usePreapprovalStatuses(partyId, rows)
    const toggle = useTogglePreapproval(partyId)

    return (
        <Box component="section" aria-labelledby="preapprovals-heading">
            <Typography id="preapprovals-heading" variant="h6" component="h2">
                Pre-approved assets
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                Transfers of a pre-approved asset to this party complete without
                an offer to accept.
            </Typography>

            {toggle.isError &&
                (isNotSubmitted(toggle.error) ? (
                    <Alert
                        severity="error"
                        sx={{ mb: 1, overflowWrap: 'anywhere' }}
                    >
                        Couldn't change the preapproval, nothing was submitted.{' '}
                        {toggle.error.message}
                    </Alert>
                ) : (
                    <Alert
                        severity="warning"
                        sx={{ mb: 1, overflowWrap: 'anywhere' }}
                    >
                        The change may have executed, its outcome is unknown.
                        The row's status shows it once the network does.{' '}
                        {toggle.error.message}
                    </Alert>
                ))}

            {error ? (
                <Alert severity="error">
                    Couldn't read the Amulet settings. {error.message}
                </Alert>
            ) : instruments.isError ? (
                <Alert
                    severity="error"
                    action={
                        <Button
                            color="inherit"
                            size="small"
                            onClick={() => void instruments.refetch()}
                        >
                            Retry
                        </Button>
                    }
                >
                    Couldn't load the assets from the registries.{' '}
                    {instruments.error.message}
                </Alert>
            ) : isLoading || instruments.isPending ? (
                <PageLoader />
            ) : rows.length === 0 ? (
                <Alert severity="info">
                    This network's registries list no instruments.
                </Alert>
            ) : (
                <Stack divider={<Divider flexItem />}>
                    {rows.map((row) => (
                        <PreapprovalRowItem
                            key={row.key}
                            row={row}
                            amuletIsSetUp={amuletRegistryUrl !== null}
                            readFailed={statuses.isError}
                            state={statuses.stateOf(row.key)}
                            busy={toggle.isPending}
                            onToggle={(enabled) =>
                                toggle.mutate({ row, enabled })
                            }
                            onRetry={statuses.refetch}
                        />
                    ))}
                </Stack>
            )}
        </Box>
    )
}

function PreapprovalRowItem({
    row,
    amuletIsSetUp,
    readFailed,
    state,
    busy,
    onToggle,
    onRetry,
}: {
    row: PreapprovalRow
    amuletIsSetUp: boolean
    /** The whole status read failed, not this row's alone. */
    readFailed: boolean
    state: PreapprovalRowState
    /** Another toggle is under way. */
    busy: boolean
    onToggle: (enabled: boolean) => void
    onRetry: () => void
}) {
    const name = formatInstrumentName(row.instrument)
    // Without Amulet settings, Amulet is read as a utility instrument, whose
    // own read only fails when it isn't one.
    const notSetUp =
        !amuletIsSetUp &&
        isAmuletId(row.instrument) &&
        state.state === 'error' &&
        !readFailed
    const sharedContract =
        state.state === 'enabled' && state.coversOtherInstruments

    return (
        <Box sx={{ py: 1 }}>
            <Typography variant="subtitle2" sx={{ wordBreak: 'break-word' }}>
                {name}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography
                    variant="body2"
                    color="text.secondary"
                    noWrap
                    sx={{ flex: 1, minWidth: 0 }}
                >
                    {new URL(row.registryUrl).host}
                </Typography>
                {notSetUp ? null : state.state === 'error' ? (
                    <Button size="small" onClick={onRetry}>
                        Retry
                    </Button>
                ) : (
                    <>
                        <Typography variant="body2">
                            {STATUS_LABEL[state.state]}
                        </Typography>
                        {state.state === 'not-visible' && (
                            <Button size="small" onClick={onRetry}>
                                Retry
                            </Button>
                        )}
                        {!sharedContract && (
                            <PreapprovalSwitch
                                name={name}
                                state={state}
                                disabled={busy}
                                onToggle={onToggle}
                            />
                        )}
                    </>
                )}
            </Stack>
            {sharedContract && (
                <Typography variant="body2" color="text.secondary">
                    Covers other assets of this registry.
                </Typography>
            )}
            {notSetUp ? (
                <Typography variant="body2" color="text.secondary">
                    Amulet isn't set up for this network.
                </Typography>
            ) : (
                state.state === 'error' && (
                    <Typography
                        variant="body2"
                        color="error"
                        sx={{ wordBreak: 'break-word' }}
                    >
                        Couldn't read the status. {state.error}
                    </Typography>
                )
            )}
        </Box>
    )
}

function PreapprovalSwitch({
    name,
    state,
    disabled,
    onToggle,
}: {
    name: string
    state: Exclude<PreapprovalRowState, { state: 'error' }>
    disabled: boolean
    onToggle: (enabled: boolean) => void
}) {
    // While a toggle waits, the switch shows where it is going.
    const checked =
        state.state === 'updating' || state.state === 'not-visible'
            ? state.enabled
            : state.state === 'enabled'
    const settled = state.state === 'enabled' || state.state === 'disabled'

    return (
        <Switch
            size="small"
            checked={checked}
            disabled={disabled || !settled}
            onChange={(event) => onToggle(event.target.checked)}
            slotProps={{
                input: {
                    'aria-label': `${checked ? 'Disable' : 'Enable'} preapproval for ${name}`,
                },
            }}
        />
    )
}

function DevNetTapSection({ partyId }: { partyId: string }) {
    const isDevNet = useIsDevNet()
    const { rows } = usePreapprovalRows()
    const tap = useTap(partyId)
    const [amount, setAmount] = useState(DEFAULT_TAP_AMOUNT)
    const [tapped, setTapped] = useState<string>()

    if (!isDevNet.data) return null

    const symbol =
        rows.find((row) => row.kind === 'amulet')?.instrument.symbol ?? 'Amulet'
    const trimmed = amount.trim()
    const amountError = tapAmountError(trimmed)
    const invalid = amountError !== undefined

    const submit = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault()
        if (invalid) return
        setTapped(undefined)
        tap.mutate(trimmed, {
            onSuccess: () => {
                setTapped(`${trimmed} ${symbol}`)
                setAmount(DEFAULT_TAP_AMOUNT)
            },
        })
    }

    return (
        <Box component="section" aria-labelledby="devnet-tap-heading">
            <Typography id="devnet-tap-heading" variant="h6" component="h2">
                DevNet tap
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                Get free Amulet for testing on this DevNet.
            </Typography>
            <Stack component="form" spacing={1} onSubmit={submit}>
                {tapped && <Alert severity="success">Tapped {tapped}.</Alert>}
                {tap.isError &&
                    (isNotSubmitted(tap.error) ? (
                        <Alert severity="error">
                            The tap failed, nothing was submitted.{' '}
                            {tap.error.message}
                        </Alert>
                    ) : (
                        <Alert severity="warning">
                            The tap may have executed, its outcome is unknown.
                            Check Assets or History before you tap again.{' '}
                            {tap.error.message}
                        </Alert>
                    ))}
                <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: 'flex-start' }}
                >
                    <TextField
                        label="Amount"
                        size="small"
                        value={amount}
                        onChange={(event) => {
                            setAmount(event.target.value)
                            setTapped(undefined)
                        }}
                        error={invalid}
                        helperText={amountError}
                        disabled={tap.isPending}
                        slotProps={{
                            htmlInput: { inputMode: 'decimal' },
                            input: {
                                endAdornment: (
                                    <InputAdornment position="end">
                                        {symbol}
                                    </InputAdornment>
                                ),
                            },
                        }}
                        sx={{ flex: 1 }}
                    />
                    <Button
                        type="submit"
                        variant="contained"
                        disabled={invalid}
                        loading={tap.isPending}
                    >
                        Tap
                    </Button>
                </Stack>
            </Stack>
        </Box>
    )
}
