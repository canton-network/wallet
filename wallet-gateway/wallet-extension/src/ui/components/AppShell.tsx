// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import LockOutlined from '@mui/icons-material/LockOutlined'
import Logout from '@mui/icons-material/Logout'
import MenuIcon from '@mui/icons-material/Menu'
import Alert from '@mui/material/Alert'
import AppBar from '@mui/material/AppBar'
import Container from '@mui/material/Container'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem, { type MenuItemProps } from '@mui/material/MenuItem'
import Toolbar from '@mui/material/Toolbar'
import Typography from '@mui/material/Typography'
import { useQuery } from '@tanstack/react-query'
import {
    createLink,
    useMatches,
    useNavigate,
    useRouter,
} from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'

import {
    connectionStatusQuery,
    useDisconnect,
} from '@/ui/features/sessions/index.ts'
import { useLockVault } from '@/ui/features/vault/index.ts'

function AnchorMenuItem(props: MenuItemProps<'a'>) {
    return <MenuItem component="a" {...props} />
}

const MenuItemLink = createLink(AnchorMenuItem)

/** The pages that need a session. */
const CONNECTED_ITEMS = [
    { to: '/parties', label: 'Parties' },
    { to: '/assets', label: 'Assets' },
    { to: '/assets/send', label: 'Send' },
    { to: '/transfers/incoming', label: 'Incoming transfers' },
    { to: '/transfers', label: 'Outgoing transfers' },
    { to: '/allocations', label: 'Allocations' },
    { to: '/history', label: 'Transaction history' },
    { to: '/registries', label: 'Registries' },
    { to: '/settings', label: 'Settings' },
] as const

/** The pages that also work while signed out. */
const SETUP_ITEMS = [
    { to: '/networks', label: 'Networks' },
    { to: '/idps', label: 'Identity providers' },
] as const

/** While signed out, the way back to the network picker. */
const SIGNED_OUT_ITEMS = [{ to: '/connect', label: 'Connect' }] as const

const APPROVAL_ROUTES = new Set<string>([
    '/_unlocked/approve-site',
    '/_unlocked/_connected/approve-transaction',
])

/** Leaving an approval page would leave the dApp waiting, so those pages offer only Lock. */
function useNavItems(connected: boolean) {
    const onApprovalPage = useMatches({
        select: (matches) =>
            matches.some((match) => APPROVAL_ROUTES.has(match.routeId)),
    })
    if (onApprovalPage) return []
    return connected
        ? [...CONNECTED_ITEMS, ...SETUP_ITEMS]
        : [...SIGNED_OUT_ITEMS, ...SETUP_ITEMS]
}

export function AppShell({ children }: { children: ReactNode }) {
    const router = useRouter()
    const navigate = useNavigate()
    const lock = useLockVault()
    const signOut = useDisconnect()
    const connected = useQuery(connectionStatusQuery()).data === 'connected'
    const navItems = useNavItems(connected)
    const [anchor, setAnchor] = useState<HTMLElement | null>(null)
    const close = () => setAnchor(null)

    return (
        <>
            <AppBar position="sticky" color="default" elevation={0}>
                <Toolbar variant="dense" sx={{ gap: 1 }}>
                    <Typography
                        variant="h6"
                        component="span"
                        sx={{ flexGrow: 1, fontWeight: 600 }}
                    >
                        Wallet
                    </Typography>
                    <IconButton
                        edge="end"
                        color="inherit"
                        aria-label="Menu"
                        aria-controls={anchor ? 'app-menu' : undefined}
                        aria-haspopup="true"
                        aria-expanded={anchor ? 'true' : undefined}
                        onClick={(event) => setAnchor(event.currentTarget)}
                    >
                        <MenuIcon />
                    </IconButton>
                    <Menu
                        id="app-menu"
                        anchorEl={anchor}
                        open={anchor !== null}
                        onClose={close}
                        anchorOrigin={{
                            vertical: 'bottom',
                            horizontal: 'right',
                        }}
                        transformOrigin={{
                            vertical: 'top',
                            horizontal: 'right',
                        }}
                    >
                        {navItems.length > 0 && [
                            ...navItems.map(({ to, label }) => (
                                <MenuItemLink
                                    key={to}
                                    to={to}
                                    activeOptions={{ exact: true }}
                                    activeProps={{ selected: true }}
                                    onClick={close}
                                >
                                    {label}
                                </MenuItemLink>
                            )),
                            <Divider key="divider" />,
                        ]}
                        {connected && (
                            <MenuItem
                                disabled={signOut.isPending}
                                onClick={() => {
                                    close()
                                    signOut.mutate(undefined, {
                                        onSuccess: () =>
                                            void navigate({ to: '/connect' }),
                                    })
                                }}
                            >
                                <ListItemIcon>
                                    <Logout fontSize="small" />
                                </ListItemIcon>
                                <ListItemText>Sign out</ListItemText>
                            </MenuItem>
                        )}
                        <MenuItem
                            disabled={lock.isPending}
                            // The guards then send this page to /unlock.
                            onClick={() => {
                                close()
                                lock.mutate(undefined, {
                                    onSuccess: () => void router.invalidate(),
                                })
                            }}
                        >
                            <ListItemIcon>
                                <LockOutlined fontSize="small" />
                            </ListItemIcon>
                            <ListItemText>Lock</ListItemText>
                        </MenuItem>
                    </Menu>
                </Toolbar>
            </AppBar>
            <Container component="main" maxWidth="md" sx={{ py: 2 }}>
                {lock.isError && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                        Couldn't lock the wallet. Try again.
                    </Alert>
                )}
                {signOut.isError && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                        Couldn't sign out. {signOut.error.message}
                    </Alert>
                )}
                {children}
            </Container>
        </>
    )
}
