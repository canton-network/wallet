// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TxChangedEvent } from '@canton-network/dapp-sdk'
import {
    useAccounts,
    useConnection,
    usePrepareExecute,
    useTxChanged,
} from '@canton-network/dapp-sdk-react'
import { LoaderCircle, Wallet } from 'lucide-react'
import { useState, useTransition } from 'react'

import { Card } from './Card.tsx'
import { Connected } from './Connected.tsx'
import { ErrorAlert } from './ErrorAlert.tsx'
import { Header } from './Header.tsx'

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

    const connected = !!status?.connection.isConnected

    return (
        <>
            <Header connected={connected} />
            <main className="mx-auto max-w-5xl px-6 py-10">
                {status && connected ? (
                    <Connected
                        status={status}
                        accounts={accounts}
                        transactions={transactions}
                        busy={pending || submission.isPending}
                        openWallet={() => run(open)}
                        disconnect={() => run(disconnect)}
                        ping={
                            primaryAccount &&
                            (() => ping(primaryAccount.partyId))
                        }
                    />
                ) : (
                    <Card
                        className="mx-auto mt-[10svh] max-w-md text-center"
                        title={
                            <span className="bg-brand bg-clip-text text-2xl font-semibold text-transparent">
                                Build on Canton
                            </span>
                        }
                        description="Connect a Canton wallet to see your accounts and submit your first transaction."
                        footer={
                            <button
                                className="btn w-full"
                                data-size="lg"
                                disabled={!isInitialized || pending}
                                onClick={() => run(connect)}
                            >
                                {pending ? (
                                    <LoaderCircle className="animate-spin" />
                                ) : (
                                    <Wallet />
                                )}
                                {pending ? 'Connecting…' : 'Connect wallet'}
                            </button>
                        }
                    />
                )}
            </main>
            <ErrorAlert error={submission.error ?? error} />
        </>
    )
}
