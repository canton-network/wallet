// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TxChangedEvent } from '@canton-network/dapp-sdk'
import {
    useAccounts,
    useConnection,
    usePrepareExecute,
    useTxChanged,
} from '@canton-network/dapp-sdk-react'
import { useState, useTransition } from 'react'

import { Card, Connected } from './components.tsx'

export function App() {
    const { status, isInitialized, connect, disconnect, open, error } =
        useConnection()
    const { accounts, primaryAccount } = useAccounts()
    const submission = usePrepareExecute()
    const [pending, startTransition] = useTransition()
    const [transactions, setTransactions] = useState<TxChangedEvent[]>([])
    useTxChanged((event) => setTransactions((previous) => [event, ...previous]))

    function run(action: () => Promise<void>) {
        submission.reset()
        startTransition(action)
    }

    function ping(partyId: string) {
        submission.mutate({
            commands: [
                {
                    CreateCommand: {
                        templateId:
                            '#canton-builtin-admin-workflow-ping:Canton.Internal.Ping:Ping',
                        createArguments: {
                            id: `my-test-${Date.now()}`,
                            initiator: partyId,
                            responder: partyId,
                        },
                    },
                },
            ],
        })
    }

    const shownError = submission.error ?? error
    return (
        <main>
            {status?.connection.isConnected ? (
                <Connected
                    status={status}
                    accounts={accounts}
                    transactions={transactions}
                    busy={pending || submission.isPending}
                    openWallet={() => run(open)}
                    disconnect={() => run(disconnect)}
                    ping={
                        primaryAccount && (() => ping(primaryAccount.partyId))
                    }
                />
            ) : (
                <div className="disconnected">
                    <Card title="Canton dApp">
                        <p>Connect a Canton wallet to get started.</p>
                        <div className="actions">
                            <button
                                className="primary"
                                disabled={!isInitialized || pending}
                                onClick={() => run(connect)}
                            >
                                Connect wallet
                            </button>
                        </div>
                    </Card>
                </div>
            )}
            {shownError && (
                <p className="error" role="alert">
                    {shownError.message}
                </p>
            )}
        </main>
    )
}
