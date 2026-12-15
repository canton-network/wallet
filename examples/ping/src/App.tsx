import { handleErrorToast } from '@canton-network/core-wallet-ui-components'
import { useConnection, useDappSdk } from '@canton-network/dapp-sdk-react'

import './App.css'
import { useContext, useEffect, useState } from 'react'

import { Accounts } from './components/Accounts.tsx'
import Holdings from './components/Holdings.tsx'
import { LedgerQuery } from './components/LedgerQuery.tsx'
import { LedgerSubmission } from './components/LedgerSubmission.tsx'
import { PostEvents } from './components/PostEvents.tsx'
import { Signing } from './components/Signing.tsx'
import { Status } from './components/Status.tsx'
import { WindowMessages } from './components/WindowMessages.tsx'
import { ErrorContext } from './ErrorContext.ts'

function App() {
    const { errorMsg, setErrorMsg } = useContext(ErrorContext)
    const [loading, setLoading] = useState(false)
    const [activeTab, setActiveTab] = useState<string>('accounts')

    const sdk = useDappSdk()
    const { status, isConnected, error, connect, disconnect, open } =
        useConnection()
    const isNetworkConnected = status?.connection.isNetworkConnected ?? false

    const [ledgerApiVersion, setLedgerApiVersion] = useState<string>()

    useEffect(() => {
        if (error) {
            console.error('Wallet error:', error)
            handleErrorToast(error)
        }
    }, [error])

    useEffect(() => {
        if (isNetworkConnected) {
            void sdk
                .ledgerApi({
                    requestMethod: 'get',
                    resource: '/v2/version',
                })
                .then((result) => {
                    setLedgerApiVersion(result.version)
                })
        }
    }, [sdk, isNetworkConnected])

    const shownError = errorMsg || error?.message

    return (
        <div>
            <h1>Example dApp</h1>
            <div className="card">
                <div
                    style={{
                        gap: '10px',
                        display: 'flex',
                        justifyContent: 'center',
                    }}
                >
                    {isConnected ? (
                        <button
                            data-testid="disconnect-wallet"
                            disabled={loading}
                            onClick={() => {
                                setLoading(true)
                                void disconnect().finally(() => {
                                    setLoading(false)
                                })
                            }}
                        >
                            disconnect
                        </button>
                    ) : (
                        <button
                            data-testid="connect-wallet"
                            disabled={loading}
                            onClick={() => {
                                console.log('Connecting to Wallet...')
                                setLoading(true)
                                setErrorMsg('')
                                void connect().finally(() => {
                                    setLoading(false)
                                })
                            }}
                        >
                            connect to Wallet
                        </button>
                    )}
                    <button
                        data-testid="open-wallet"
                        disabled={!isConnected || loading}
                        onClick={() => {
                            console.log('Opening to Wallet...')
                            void open()
                        }}
                    >
                        open Wallet
                    </button>
                </div>
                {loading && <p>Loading...</p>}
                {shownError && (
                    <p className="error">
                        <b>Error:</b> <i>{shownError}</i>
                    </p>
                )}
                <Status
                    status={isConnected ? status : undefined}
                    ledgerApiVersion={ledgerApiVersion}
                />
                <br />
            </div>

            <div className="tabs">
                <div className="tab-buttons">
                    {isConnected && (
                        <button
                            className={activeTab === 'accounts' ? 'active' : ''}
                            onClick={() => setActiveTab('accounts')}
                        >
                            Accounts
                        </button>
                    )}
                    {isConnected && (
                        <button
                            className={activeTab === 'holdings' ? 'active' : ''}
                            onClick={() => setActiveTab('holdings')}
                        >
                            Holdings
                        </button>
                    )}
                    {window.canton && (
                        <button
                            className={
                                activeTab === 'postEvents' ? 'active' : ''
                            }
                            onClick={() => setActiveTab('postEvents')}
                        >
                            Post Events
                        </button>
                    )}
                    <button
                        className={
                            activeTab === 'windowMessages' ? 'active' : ''
                        }
                        onClick={() => setActiveTab('windowMessages')}
                    >
                        Window Messages
                    </button>
                    {isConnected && (
                        <button
                            className={
                                activeTab === 'ledgerQuery' ? 'active' : ''
                            }
                            onClick={() => setActiveTab('ledgerQuery')}
                        >
                            Ledger Query
                        </button>
                    )}
                    {isConnected && (
                        <button
                            className={
                                activeTab === 'ledgerSubmission' ? 'active' : ''
                            }
                            onClick={() => setActiveTab('ledgerSubmission')}
                        >
                            Ledger Submission
                        </button>
                    )}
                    {isConnected && (
                        <button
                            className={activeTab === 'signing' ? 'active' : ''}
                            onClick={() => setActiveTab('signing')}
                        >
                            Signing
                        </button>
                    )}
                </div>

                <div className="tab-content">
                    <div
                        style={{
                            display:
                                activeTab === 'accounts' ? 'block' : 'none',
                        }}
                    >
                        <Accounts />
                    </div>

                    <div
                        style={{
                            display:
                                activeTab === 'holdings' ? 'block' : 'none',
                        }}
                    >
                        <Holdings />
                    </div>
                    <div
                        style={{
                            display:
                                activeTab === 'postEvents' ? 'block' : 'none',
                        }}
                    >
                        <PostEvents />
                    </div>
                    <div
                        style={{
                            display:
                                activeTab === 'windowMessages'
                                    ? 'block'
                                    : 'none',
                        }}
                    >
                        <WindowMessages />
                    </div>
                    <div
                        style={{
                            display:
                                activeTab === 'ledgerQuery' ? 'block' : 'none',
                        }}
                    >
                        <LedgerQuery />
                    </div>
                    <div
                        style={{
                            display:
                                activeTab === 'ledgerSubmission'
                                    ? 'block'
                                    : 'none',
                        }}
                    >
                        <LedgerSubmission />
                    </div>
                    <div
                        style={{
                            display: activeTab === 'signing' ? 'block' : 'none',
                        }}
                    >
                        <Signing />
                    </div>
                </div>
            </div>
        </div>
    )
}

export default App
