import { useConnection } from '@canton-network/dapp-sdk-react'
import { PillButton } from '@components/ui/PillButton'
import { Box, Typography } from '@mui/material'
import { createFileRoute, Navigate } from '@tanstack/react-router'

export const Route = createFileRoute('/connect')({
    component: RouteComponent,
})

function RouteComponent() {
    const { connect, isConnected } = useConnection()

    if (isConnected) {
        return <Navigate to="/dashboard" />
    }

    return (
        <Box
            sx={{
                position: 'fixed',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 3,
                // bgcolor: 'background.paper',
                px: 2,
            }}
        >
            <Typography variant="h4" sx={{ color: 'text.primary' }}>
                Welcome to
            </Typography>
            <Typography
                variant="h2"
                component="h1"
                sx={{
                    color: 'text.primary',
                    fontWeight: 700,
                    textAlign: 'center',
                }}
            >
                Splice Portfolio
            </Typography>
            <PillButton
                onClick={() => void connect()}
                size="large"
                sx={{ mt: 2, px: 4, py: 2 }}
            >
                Connect Wallet
            </PillButton>
        </Box>
    )
}
