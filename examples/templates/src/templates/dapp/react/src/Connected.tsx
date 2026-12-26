// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    StatusEvent,
    TxChangedEvent,
    Wallet,
} from '@canton-network/dapp-sdk'
import {
    ChevronDown,
    ExternalLink,
    LoaderCircle,
    LogOut,
    User,
    Zap,
} from 'lucide-react'

import { Card } from './Card.tsx'
import { CopyButton } from './CopyButton.tsx'
import { Empty } from './Empty.tsx'

/** The Basecoat badge variant that shows a transaction's status */
const statusVariant: Record<TxChangedEvent['status'], string> = {
    pending: 'outline',
    signed: 'secondary',
    executed: 'primary',
    failed: 'destructive',
}

type ConnectedProps = {
    status: StatusEvent
    accounts: Wallet[]
    transactions: TxChangedEvent[]
    busy: boolean
    openWallet: () => void
    disconnect: () => void
    ping: (() => void) | undefined
}

export function Connected({
    status,
    accounts,
    transactions,
    busy,
    openWallet,
    disconnect,
    ping,
}: ConnectedProps) {
    return (
        <div className="flex flex-col gap-6">
            <Card
                title={
                    <>
                        Welcome{' '}
                        <span className="bg-brand bg-clip-text text-transparent">
                            {status.session?.userId ?? ''}
                        </span>
                    </>
                }
                description={`Connected to ${status.network?.networkId ?? 'an unknown network'} through ${status.provider.id ?? 'an unknown wallet'}.`}
                action={
                    busy && (
                        <span className="badge" data-variant="secondary">
                            <LoaderCircle className="animate-spin" />
                            Waiting for wallet
                        </span>
                    )
                }
                footer={
                    <>
                        <button
                            className="btn"
                            disabled={busy || !accounts.length || !ping}
                            onClick={ping}
                        >
                            <Zap />
                            Ping
                        </button>
                        <button
                            className="btn"
                            data-variant="outline"
                            disabled={busy}
                            onClick={openWallet}
                        >
                            <ExternalLink />
                            Open wallet
                        </button>
                        <button
                            className="btn ms-auto"
                            data-variant="ghost"
                            disabled={busy}
                            onClick={disconnect}
                        >
                            <LogOut />
                            Disconnect
                        </button>
                    </>
                }
            />
            <div className="grid gap-6 md:grid-cols-2">
                <Card
                    title="Accounts"
                    description={`${accounts.length} shared with this dApp`}
                >
                    {accounts.length ? (
                        <div className="item-group">
                            {accounts.map((account) => (
                                <div
                                    key={account.partyId}
                                    className="item"
                                    data-variant="outline"
                                    data-size="sm"
                                >
                                    <figure className="bg-muted size-8 rounded-full">
                                        <User className="size-4" />
                                    </figure>
                                    <section className="min-w-0">
                                        <h3 className="font-mono text-xs break-all">
                                            {account.partyId}
                                        </h3>
                                    </section>
                                    <aside>
                                        {account.primary && (
                                            <span className="badge">
                                                primary
                                            </span>
                                        )}
                                        <CopyButton text={account.partyId} />
                                    </aside>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <Empty title="No accounts">
                            The wallet hasn't shared any accounts yet.
                        </Empty>
                    )}
                </Card>
                <Card
                    title="Transactions"
                    description={`${transactions.length} this session`}
                >
                    {transactions.length ? (
                        <div className="accordion">
                            {transactions.map((transaction, index) => (
                                <details key={transactions.length - index}>
                                    <summary className="gap-2">
                                        <span className="flex min-w-0 items-center gap-2">
                                            <span
                                                className="badge"
                                                data-variant={
                                                    statusVariant[
                                                        transaction.status
                                                    ]
                                                }
                                            >
                                                {transaction.status}
                                            </span>
                                            <span className="truncate font-mono text-xs">
                                                {transaction.commandId}
                                            </span>
                                        </span>
                                        <ChevronDown />
                                    </summary>
                                    <pre className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-xs">
                                        <code>
                                            {JSON.stringify(
                                                transaction,
                                                undefined,
                                                4
                                            )}
                                        </code>
                                    </pre>
                                </details>
                            ))}
                        </div>
                    ) : (
                        <Empty title="No transactions yet">
                            Select <strong>Ping</strong> to submit one.
                        </Empty>
                    )}
                </Card>
            </div>
        </div>
    )
}
