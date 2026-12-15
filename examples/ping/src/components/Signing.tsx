// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useConnection, useSignMessage } from '@canton-network/dapp-sdk-react'
import { useContext, useState } from 'react'

import { ErrorContext } from '../ErrorContext.ts'
import { prettyjson } from '../utils.ts'

export function Signing() {
    const { setErrorMsg } = useContext(ErrorContext)
    const [message, setMessage] = useState('')
    const { isConnected: connected } = useConnection()
    const {
        mutateAsync: sign,
        data: result,
        isPending: loading,
    } = useSignMessage()

    function signMessage() {
        setErrorMsg('')
        sign({ message }).catch((err: unknown) => {
            console.error('Error signing message:', err)
            setErrorMsg(
                err instanceof Error ? err.message : JSON.stringify(err)
            )
        })
    }

    return (
        connected && (
            <div className="card">
                <h2>Signing</h2>
                <div
                    style={{
                        display: 'flex',
                        gap: '10px',
                        justifyContent: 'center',
                        alignItems: 'center',
                    }}
                >
                    <input
                        type="text"
                        aria-label="Message to sign"
                        placeholder="Message to sign"
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        disabled={loading}
                        style={{ flex: 1, maxWidth: '400px' }}
                    />
                    <button
                        disabled={loading || !message}
                        onClick={signMessage}
                    >
                        signMessage
                    </button>
                </div>

                {loading && <p>Loading...</p>}

                {result && (
                    <div>
                        <h3>Result</h3>
                        <div className="terminal-display">
                            <pre>{prettyjson(result)}</pre>
                        </div>
                    </div>
                )}
            </div>
        )
    )
}
