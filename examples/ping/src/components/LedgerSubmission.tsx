import { parsePreparedTransaction } from '@canton-network/core-tx-visualizer'
import type * as sdk from '@canton-network/dapp-sdk'
import {
    useAccounts,
    useConnection,
    useLedgerApi,
    usePrepareExecute,
    usePrepareExecuteAndWait,
    useTxChanged,
} from '@canton-network/dapp-sdk-react'
import { useContext, useState } from 'react'

import {
    createPingCommand,
    exercisePongCommand,
} from '../commands/createPingCommand.ts'
import { ErrorContext } from '../ErrorContext.ts'
import { prettyjson } from '../utils.ts'

export function LedgerSubmission() {
    const { setErrorMsg } = useContext(ErrorContext)
    const { isConnected: connected } = useConnection()
    const { primaryAccount } = useAccounts()
    const primaryParty = primaryAccount?.partyId

    const execute = usePrepareExecute()
    const executeAndWait = usePrepareExecuteAndWait()
    const ledgerApi = useLedgerApi()
    const loading =
        execute.isPending || executeAndWait.isPending || ledgerApi.isPending

    const [transactions, setTransactions] = useState<
        sdk.dappAPI.TxChangedEvent[]
    >([])
    useTxChanged((event) => setTransactions((prev) => [event, ...prev]))

    function reportError(action: string) {
        return (err: unknown) => {
            console.error(`Error ${action}:`, err)
            setErrorMsg(
                err instanceof Error ? err.message : JSON.stringify(err)
            )
        }
    }

    function createPingContract() {
        setErrorMsg('')
        execute
            .mutateAsync(createPingCommand(primaryParty!))
            .catch(reportError('creating ping contract'))
    }

    function createPingContractAndWait() {
        setErrorMsg('')
        executeAndWait
            .mutateAsync(createPingCommand(primaryParty!))
            .catch(reportError('creating ping contract'))
    }

    async function getByUpdateId(updateId: string) {
        return ledgerApi.mutateAsync({
            requestMethod: 'post',
            resource: `/v2/updates/update-by-id`,
            body: {
                updateId,
                updateFormat: {
                    includeTransactions: {
                        eventFormat: {
                            filtersByParty: {
                                [primaryParty!]: {
                                    cumulative: [
                                        {
                                            identifierFilter: {
                                                TemplateFilter: {
                                                    value: {
                                                        templateId:
                                                            '#canton-builtin-admin-workflow-ping:Canton.Internal.Ping:Ping',
                                                        includeInterfaceView: true,
                                                        includeCreatedEventBlob: true,
                                                    },
                                                },
                                            },
                                        },
                                    ],
                                },
                            },
                            verbose: false,
                        },
                        transactionShape: 'TRANSACTION_SHAPE_ACS_DELTA',
                    },
                },
            },
        })
    }

    async function exercisePong(updateId: string) {
        const responseByUpdateId = await getByUpdateId(updateId)
        const update = responseByUpdateId.update
        if (!update || !('Transaction' in update)) {
            throw new Error('Expected transaction update')
        }
        const created = update.Transaction.value.events.find(
            (event) => 'CreatedEvent' in event
        )
        if (!created) {
            throw new Error('Expected the ping to be created')
        }
        await execute.mutateAsync(
            exercisePongCommand(created.CreatedEvent.contractId)
        )
    }

    return (
        connected && (
            <div className="card">
                <h2>Ledger Submission</h2>
                <button
                    disabled={!primaryParty || loading}
                    onClick={createPingContract}
                >
                    create Ping contract
                </button>
                <button
                    disabled={!primaryParty || loading}
                    onClick={createPingContractAndWait}
                >
                    create Ping contract and wait
                </button>
                {transactions.length > 0 && (
                    <div>
                        <p>Total transactions: {transactions.length}</p>
                        <div className="terminal-display">
                            <pre>
                                {transactions.map((msg) => {
                                    const preparedTransaction = (
                                        'preparedTransaction' in msg
                                            ? msg.preparedTransaction
                                            : ''
                                    ) as string

                                    const parsed =
                                        parsePreparedTransaction(
                                            preparedTransaction
                                        )
                                    return (
                                        <>
                                            {msg.status === 'executed' &&
                                                parsed.isCreate &&
                                                parsed.entityName ===
                                                    'Ping' && (
                                                    <button
                                                        onClick={() => {
                                                            setErrorMsg('')
                                                            exercisePong(
                                                                msg.payload
                                                                    .updateId
                                                            ).catch(
                                                                reportError(
                                                                    'exercising pong contract'
                                                                )
                                                            )
                                                        }}
                                                    >
                                                        Exercise Pong
                                                    </button>
                                                )}
                                            <p>{prettyjson(msg)}</p>
                                            <p>{prettyjson(parsed)}</p>
                                        </>
                                    )
                                })}
                            </pre>
                        </div>
                    </div>
                )}{' '}
            </div>
        )
    )
}
