// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import * as sdk from '@canton-network/dapp-sdk'
import { useState } from 'react'

import { prettyjson } from '../utils.ts'

// Wallet Gateway forwards only these methods
type Method = Extract<sdk.dappAPI.RequestMethod, 'get' | 'post'>

type JsonField = 'path' | 'query' | 'body'

type Result =
    | { status: 'loading' }
    | { status: 'success'; data: object }
    | { status: 'rejected'; error: object }

const FIELDS: { field: JsonField; label: string; placeholder: string }[] = [
    { field: 'path', label: 'Path params', placeholder: '{ "party": "..." }' },
    { field: 'query', label: 'Query params', placeholder: '{ "limit": 10 }' },
    { field: 'body', label: 'Body', placeholder: '{ ... }' },
]

const errorDetails = (error: unknown): object =>
    error instanceof Error
        ? {
              message: error.message,
              ...('code' in error ? { code: error.code } : {}),
              ...('data' in error && error.data !== undefined
                  ? { data: error.data }
                  : {}),
              ...(error.cause ? { cause: error.cause } : {}),
          }
        : typeof error === 'object' && error !== null
          ? error
          : { error: String(error) }

const parseJsonObject = (
    text: string
): { value?: Record<string, unknown> } | { error: string } => {
    if (!text.trim()) {
        return {}
    }
    try {
        const value: unknown = JSON.parse(text)
        if (
            typeof value !== 'object' ||
            value === null ||
            Array.isArray(value)
        ) {
            return { error: 'must be a JSON object' }
        }
        return { value: value as Record<string, unknown> }
    } catch {
        return { error: 'is not valid JSON' }
    }
}

export function LedgerApi(props: {
    connectResult?: sdk.dappAPI.ConnectResult
}) {
    const [method, setMethod] = useState<Method>('get')
    const [endpoint, setEndpoint] = useState('')
    const [json, setJson] = useState<Record<JsonField, string>>({
        path: '',
        query: '',
        body: '',
    })
    const [validationError, setValidationError] = useState<string>()
    const [result, setResult] = useState<Result>()

    const connected = props.connectResult?.isConnected ?? false

    const send = async () => {
        const params: sdk.dappAPI.LedgerApiParams = {
            requestMethod: method,
            resource: endpoint.trim(),
        }
        if (!params.resource) {
            setValidationError('Endpoint is required')
            return
        }
        for (const { field, label } of FIELDS) {
            const parsed = parseJsonObject(json[field])
            if ('error' in parsed) {
                setValidationError(`${label} ${parsed.error}`)
                return
            }
            if (parsed.value) {
                params[field] = parsed.value
            }
        }
        setValidationError(undefined)

        setResult({ status: 'loading' })
        try {
            // oxlint-disable-next-line typescript/no-deprecated -- the endpoint is typed in by the user
            const data = await sdk.ledgerApi(params)
            setResult({ status: 'success', data })
        } catch (error) {
            setResult({ status: 'rejected', error: errorDetails(error) })
        }
    }

    return (
        connected && (
            <div className="card">
                <h2>Ledger API</h2>
                <p>
                    Calls a Ledger API endpoint through Wallet Gateway. Write
                    the path as in the Ledger API spec, keeping placeholders
                    like <code>/v2/parties/{'{party}'}</code>. Put placeholder
                    values in Path params, and URL query values in Query params.
                </p>
                <form
                    style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                    }}
                    onSubmit={(e) => {
                        e.preventDefault()
                        void send()
                    }}
                >
                    <label
                        htmlFor="ledger-api-endpoint"
                        style={{ textAlign: 'left' }}
                    >
                        Endpoint
                    </label>
                    <div style={{ display: 'flex', gap: '10px' }}>
                        <select
                            aria-label="Method"
                            data-testid="ledger-api-method"
                            value={method}
                            onChange={(e) =>
                                setMethod(e.target.value as Method)
                            }
                        >
                            <option value="get">GET</option>
                            <option value="post">POST</option>
                        </select>
                        <input
                            id="ledger-api-endpoint"
                            data-testid="ledger-api-endpoint"
                            style={{ flex: 1 }}
                            type="text"
                            placeholder="/v2/state/ledger-end"
                            value={endpoint}
                            onChange={(e) => setEndpoint(e.target.value)}
                        />
                    </div>
                    {FIELDS.map(({ field, label, placeholder }) => (
                        <div
                            key={field}
                            style={{
                                display: 'flex',
                                flexDirection: 'column',
                                textAlign: 'left',
                            }}
                        >
                            <label htmlFor={`ledger-api-${field}`}>
                                {label}
                            </label>
                            <textarea
                                id={`ledger-api-${field}`}
                                data-testid={`ledger-api-${field}`}
                                rows={3}
                                placeholder={placeholder}
                                value={json[field]}
                                onChange={(e) =>
                                    setJson((prev) => ({
                                        ...prev,
                                        [field]: e.target.value,
                                    }))
                                }
                            />
                        </div>
                    ))}
                    <button
                        data-testid="ledger-api-send"
                        type="submit"
                        disabled={result?.status === 'loading'}
                    >
                        send
                    </button>
                </form>
                {validationError && (
                    <p className="error" data-testid="ledger-api-validation">
                        {validationError}
                    </p>
                )}
                {result?.status === 'loading' && <p>Loading...</p>}
                {result && result.status !== 'loading' && (
                    <div
                        data-testid="ledger-api-result"
                        data-status={result.status}
                    >
                        <strong
                            style={{
                                color:
                                    result.status === 'success'
                                        ? 'green'
                                        : 'red',
                            }}
                        >
                            {result.status}
                        </strong>
                        <div className="terminal-display">
                            <pre>
                                {prettyjson(
                                    result.status === 'success'
                                        ? result.data
                                        : result.error
                                )}
                            </pre>
                        </div>
                    </div>
                )}
            </div>
        )
    )
}
