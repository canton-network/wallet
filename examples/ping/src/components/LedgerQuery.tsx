import {
    useAccounts,
    useConnection,
    useLedgerApi,
} from '@canton-network/dapp-sdk-react'
import { useContext, useState } from 'react'

import { ErrorContext } from '../ErrorContext.ts'
import { prettyjson } from '../utils.ts'

export function LedgerQuery() {
    const { setErrorMsg } = useContext(ErrorContext)
    const { isConnected: connected } = useConnection()
    const { primaryAccount } = useAccounts()
    const primaryParty = primaryAccount?.partyId
    const { mutateAsync: ledgerApi, isPending: loading } = useLedgerApi()
    const [queryResponses, setQueryResponses] = useState<
        Array<{ timestamp: Date; data: object }>
    >([])

    function queryPreferredPackages(party: string) {
        setErrorMsg('')
        ledgerApi({
            requestMethod: 'post',
            resource: '/v2/interactive-submission/preferred-packages',
            body: {
                packageVettingRequirements: [
                    {
                        parties: [party],
                        packageName: 'canton-builtin-admin-workflow-ping',
                    },
                ],
            },
        })
            .then((response) => {
                setQueryResponses((prev) => [
                    ...prev,
                    { timestamp: new Date(), data: response },
                ])
            })
            .catch((err: unknown) => {
                console.error('Error querying preferred packages:', err)
                setErrorMsg(
                    err instanceof Error ? err.message : JSON.stringify(err)
                )
            })
    }

    return (
        connected && (
            <div className="card">
                <h2>Ledger Querying</h2>
                <button
                    disabled={!primaryParty}
                    onClick={() => queryPreferredPackages(primaryParty!)}
                >
                    query preferred packages
                </button>

                {loading && <p>Loading...</p>}

                {queryResponses.length > 0 && (
                    <div>
                        <p>Total queries: {queryResponses.length}</p>
                        <div className="terminal-display">
                            <pre>
                                {queryResponses.map((item, index) => (
                                    <div key={index} className="terminal-item">
                                        <div
                                            style={{
                                                color: '#0ff',
                                                marginBottom: '4px',
                                            }}
                                        >
                                            Query #
                                            {queryResponses.length - index} (
                                            {item.timestamp.toLocaleTimeString()}
                                            )
                                        </div>
                                        {prettyjson(item.data)}
                                    </div>
                                ))}
                            </pre>
                        </div>
                    </div>
                )}
            </div>
        )
    )
}
