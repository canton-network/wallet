import { useConnection } from '@canton-network/dapp-sdk-react'
import { PrimaryBadge } from '@components/dashboard/primary-badge'
import { CountBadge } from '@components/ui/count-badge'
import { PillButton } from '@components/ui/PillButton'
import { PortfolioTokenProvider } from '@contexts/PortfolioTokenProvider'
import { useAccounts } from '@hooks/useAccounts'
import { useOffers } from '@hooks/useOffers'
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet'
import DashboardIcon from '@mui/icons-material/Dashboard'
import HelpOutlineOutlinedIcon from '@mui/icons-material/HelpOutlineOutlined'
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone'
import SettingsIcon from '@mui/icons-material/Settings'
import {
    Box,
    Divider,
    Drawer,
    Tooltip,
    Typography,
    type SxProps,
    type Theme,
} from '@mui/material'
import {
    createFileRoute,
    Link,
    Navigate,
    Outlet,
    useLocation,
    useMatchRoute,
    type LinkComponentProps,
} from '@tanstack/react-router'
import { useMemo, type ReactNode } from 'react'

const SIDEBAR_WIDTH = (theme: Theme) =>
    `clamp(${theme.spacing(25)}, 18vw, ${theme.spacing(35)})`

export const Route = createFileRoute('/dashboard')({
    component: RouteComponent,
})

function RouteComponent() {
    // The sidebar's offer count reads the token context too.
    return (
        <PortfolioTokenProvider>
            <DashboardLayout />
        </PortfolioTokenProvider>
    )
}

function DashboardLayout() {
    const accounts = useAccounts()
    const { isInitialized, isConnected, open, disconnect } = useConnection()
    const pathname = useLocation({ select: (location) => location.pathname })
    const matchRoute = useMatchRoute()
    const offers = useOffers()
    const activeOfferCount = useMemo(
        () =>
            offers.isLoading || offers.isError
                ? 0
                : offers.all.filter((offer) => offer.status !== 'Expired')
                      .length,
        [offers.all, offers.isLoading, offers.isError]
    )
    const wallets = useMemo(
        () =>
            accounts.slice().sort(
                // make sure primary account is first
                (a, b) =>
                    Number(b.primary) - Number(a.primary) ||
                    a.hint.localeCompare(b.hint)
            ),
        [accounts]
    )

    if (!isInitialized) {
        return null
    }

    if (!isConnected) {
        return <Navigate to="/connect" replace />
    }

    return (
        <Box sx={{ display: 'flex', minHeight: '100vh' }}>
            <Drawer
                variant="permanent"
                sx={{
                    width: SIDEBAR_WIDTH,
                    flexShrink: 0,
                    '& .MuiDrawer-paper': {
                        width: SIDEBAR_WIDTH,
                        boxSizing: 'border-box',
                        bgcolor: 'portfolio.sidebar.background',
                        borderColor: 'divider',
                        color: 'text.primary',
                    },
                }}
            >
                <Box
                    component="nav"
                    aria-label="Portfolio navigation"
                    sx={{
                        display: 'flex',
                        minHeight: '100%',
                        flexDirection: 'column',
                        px: 1,
                        py: 3,
                    }}
                >
                    <Box
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            px: 3,
                            mb: 2,
                        }}
                    >
                        <Typography
                            variant="h6"
                            component="div"
                            sx={{ fontWeight: 600, letterSpacing: 0.2 }}
                        >
                            Splice Portfolio
                        </Typography>
                    </Box>

                    <Box sx={{ display: 'grid', gap: 0.5 }}>
                        <SidebarLink
                            to="/dashboard"
                            active={Boolean(
                                matchRoute({
                                    to: '/dashboard',
                                })
                            )}
                            icon={<DashboardIcon fontSize="small" />}
                        >
                            Dashboard
                        </SidebarLink>
                        <SidebarLink
                            to="/dashboard/offers"
                            active={pathname === '/dashboard/offers'}
                            icon={<NotificationsNoneIcon fontSize="small" />}
                            endAdornment={
                                activeOfferCount > 0 ? (
                                    <CountBadge
                                        count={activeOfferCount}
                                        aria-label={`${activeOfferCount} pending ${activeOfferCount === 1 ? 'offer' : 'offers'}`}
                                    />
                                ) : undefined
                            }
                        >
                            Offers
                        </SidebarLink>
                    </Box>

                    <Divider sx={{ my: 2 }} />

                    <Box
                        sx={{
                            flex: 1,
                            minHeight: 0,
                            display: 'grid',
                            alignContent: 'start',
                            gap: 0.5,
                            overflowY: 'auto',
                            pr: 0.5,
                            mb: 2,
                            scrollbarWidth: 'thin',
                        }}
                    >
                        {wallets.map((wallet) => (
                            <SidebarLink
                                key={wallet.partyId}
                                to="/dashboard/wallet/$walletId"
                                params={{ walletId: wallet.partyId }}
                                active={Boolean(
                                    matchRoute({
                                        to: '/dashboard/wallet/$walletId',
                                        params: { walletId: wallet.partyId },
                                    })
                                )}
                                icon={
                                    <AccountBalanceWalletIcon fontSize="small" />
                                }
                                endAdornment={
                                    wallet.primary ? (
                                        <PrimaryBadge />
                                    ) : undefined
                                }
                                tooltip={wallet.hint}
                            >
                                {wallet.hint}
                            </SidebarLink>
                        ))}
                    </Box>

                    <Box sx={{ display: 'grid', gap: 1.5 }}>
                        <PillButton
                            type="button"
                            fullWidth
                            onClick={() => void open()}
                        >
                            Wallet Gateway
                        </PillButton>
                        <PillButton
                            type="button"
                            tone="danger"
                            fullWidth
                            onClick={() => void disconnect()}
                        >
                            Disconnect
                        </PillButton>
                        <SidebarLink
                            to="/dashboard/settings"
                            active={pathname === '/dashboard/settings'}
                            icon={<SettingsIcon fontSize="small" />}
                        >
                            Settings
                        </SidebarLink>
                        <SidebarLink
                            to="/dashboard/faq"
                            active={pathname === '/dashboard/faq'}
                            icon={<HelpOutlineOutlinedIcon fontSize="small" />}
                        >
                            FAQ
                        </SidebarLink>
                    </Box>
                </Box>
            </Drawer>

            <Box
                component="main"
                sx={{
                    flex: 1,
                    minWidth: 0,
                    bgcolor: 'background.default',
                }}
            >
                <Outlet />
            </Box>
        </Box>
    )
}

type SidebarLinkProps = {
    active: boolean
    icon: ReactNode
    children: ReactNode
    endAdornment?: ReactNode
    tooltip?: string
} & LinkComponentProps

function SidebarLink({
    active,
    icon,
    children,
    endAdornment,
    tooltip,
    ...linkProps
}: SidebarLinkProps) {
    return (
        <Tooltip title={tooltip ?? ''} placement="right" arrow>
            <Link
                {...linkProps}
                aria-current={active ? 'page' : undefined}
                style={{ color: 'inherit', textDecoration: 'none' }}
            >
                <Box sx={sidebarLinkSx(active, Boolean(endAdornment))}>
                    <Box
                        aria-hidden="true"
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            color: 'text.secondary',
                        }}
                    >
                        {icon}
                    </Box>
                    <Typography
                        component="span"
                        variant="body2"
                        sx={{
                            width: '100%',
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {children}
                    </Typography>
                    {endAdornment}
                </Box>
            </Link>
        </Tooltip>
    )
}

const sidebarLinkSx = (
    active: boolean,
    hasEndAdornment: boolean
): SxProps<Theme> => ({
    display: 'grid',
    gridTemplateColumns: hasEndAdornment
        ? '18px minmax(0, 1fr) auto'
        : '18px minmax(0, 1fr)',
    justifyItems: 'start',
    alignItems: 'center',
    gap: 1,
    minHeight: 34,
    px: 3,
    color: 'text.primary',
    bgcolor: active ? 'action.hover' : 'transparent',
    borderRadius: 1,
    transition: (theme) =>
        theme.transitions.create(['background-color', 'color'], {
            duration: theme.transitions.duration.shortest,
        }),
    '&:hover': {
        bgcolor: 'action.hover',
    },
})
