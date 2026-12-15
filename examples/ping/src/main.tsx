import { DappProvider } from '@canton-network/dapp-sdk-react'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './ErrorBoundary.tsx'
import { ErrorContext } from './ErrorContext.ts'
import { additionalAdapters } from './walletConnect.ts'

export function ErrorProvider({ children }: { children: React.ReactNode }) {
    const [errorMsg, setErrorMsg] = useState('')

    return (
        <ErrorContext.Provider value={{ errorMsg, setErrorMsg }}>
            {children}
        </ErrorContext.Provider>
    )
}

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <DappProvider options={{ additionalAdapters }}>
            <ErrorProvider>
                <ErrorBoundary>
                    <App />
                </ErrorBoundary>
            </ErrorProvider>
        </DappProvider>
    </StrictMode>
)
