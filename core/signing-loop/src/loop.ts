// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type {
    Error as SigningError,
    SigningStatus,
} from '@canton-network/core-signing-lib'
import { getLogger } from '@logtape/logtape'

const logger = getLogger(['core', 'signing-loop', 'LoopClient'])

const API_PATH = '/api/v1/gateway-signer'
const DEFAULT_TIMEOUT_MS = 10000
const SIGNING_STATUSES: readonly string[] = [
    'pending',
    'signed',
    'rejected',
    'failed',
]

export interface LoopClientConfig {
    baseUrl: string
    apiKey: string
    timeoutMs?: number
}

export interface LoopLink {
    linked: boolean
    link_url: string
    accepts_code: boolean
    key_available: boolean
}

export interface LoopKey {
    id: string
    name: string
    public_key: string
}

export interface LoopRequest {
    tx_id: string
    status: SigningStatus
    public_key?: string
    signature?: string
}

export interface CreateRequestBody {
    subject: string
    issuer: string
    public_key: string
    tx: string
    tx_hash: string
}

type Parser<T> = (body: unknown) => T | undefined

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null

const isOptionalString = (value: unknown): value is string | undefined =>
    value === undefined || typeof value === 'string'

const unreachable: SigningError = {
    error: 'unavailable',
    error_description: 'Loop is unreachable',
}

const httpError = (status: number): SigningError => ({
    error: `http_${status}`,
    error_description: `Loop API error ${status}`,
})

// Error messages can hold the URL or the API key, so only the code or the name is logged
function errorKind(error: unknown): string {
    if (!(error instanceof Error)) return 'unknown'
    const code = (error.cause as { code?: unknown } | undefined)?.code
    return typeof code === 'string' ? code : error.name
}

function errorFromBody(status: number, body: unknown): SigningError {
    if (!isRecord(body) || typeof body.error !== 'string' || !body.error) {
        return httpError(status)
    }
    return {
        error: body.error,
        error_description:
            typeof body.error_description === 'string'
                ? body.error_description
                : httpError(status).error_description,
    }
}

const parseLink: Parser<LoopLink> = (body) => {
    if (
        !isRecord(body) ||
        typeof body.linked !== 'boolean' ||
        typeof body.link_url !== 'string' ||
        !/^https?:\/\//.test(body.link_url) ||
        typeof body.accepts_code !== 'boolean' ||
        typeof body.key_available !== 'boolean'
    ) {
        return undefined
    }
    return {
        linked: body.linked,
        link_url: body.link_url,
        accepts_code: body.accepts_code,
        key_available: body.key_available,
    }
}

const parseKey: Parser<LoopKey> = (body) => {
    if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.name !== 'string' ||
        typeof body.public_key !== 'string'
    ) {
        return undefined
    }
    return { id: body.id, name: body.name, public_key: body.public_key }
}

const parseKeys: Parser<LoopKey[]> = (body) => {
    if (!isRecord(body) || !Array.isArray(body.keys)) {
        return undefined
    }
    const keys: LoopKey[] = []
    for (const item of body.keys) {
        const key = parseKey(item)
        if (!key) {
            return undefined
        }
        keys.push(key)
    }
    return keys
}

const parseRequest: Parser<LoopRequest> = (body) => {
    if (
        !isRecord(body) ||
        typeof body.tx_id !== 'string' ||
        typeof body.status !== 'string' ||
        !SIGNING_STATUSES.includes(body.status) ||
        !isOptionalString(body.public_key) ||
        !isOptionalString(body.signature)
    ) {
        return undefined
    }
    return {
        tx_id: body.tx_id,
        status: body.status as SigningStatus,
        ...(body.public_key !== undefined && { public_key: body.public_key }),
        ...(body.signature !== undefined && { signature: body.signature }),
    }
}

export class LoopClient {
    private readonly baseUrl: string
    private readonly apiKey: string
    private readonly timeoutMs: number

    constructor(config: LoopClientConfig) {
        this.baseUrl = config.baseUrl.replace(/\/+$/, '') + API_PATH
        this.apiKey = config.apiKey
        this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
    }

    getLink(subject: string, issuer: string) {
        return this.call(
            'GET',
            `/link?${new URLSearchParams({ subject, issuer })}`,
            parseLink
        )
    }

    createKey(subject: string, issuer: string, name: string) {
        return this.call('POST', '/keys', parseKey, { subject, issuer, name })
    }

    getKeys(subject: string, issuer: string) {
        return this.call(
            'GET',
            `/keys?${new URLSearchParams({ subject, issuer })}`,
            parseKeys
        )
    }

    createRequest(body: CreateRequestBody) {
        return this.call('POST', '/requests', parseRequest, body)
    }

    getRequest(subject: string, issuer: string, txId: string) {
        return this.call(
            'GET',
            `/requests/${encodeURIComponent(txId)}?${new URLSearchParams({ subject, issuer })}`,
            parseRequest
        )
    }

    private async call<T>(
        method: 'GET' | 'POST',
        path: string,
        parse: Parser<T>,
        body?: object
    ): Promise<T | SigningError> {
        const endpoint = `${method} ${API_PATH}${path.split('?')[0]}`
        let ok: boolean
        let status: number
        let text: string
        try {
            const response = await fetch(this.baseUrl + path, {
                method,
                headers: {
                    Accept: 'application/json',
                    Authorization: `Bearer ${this.apiKey}`,
                    ...(body !== undefined && {
                        'Content-Type': 'application/json',
                    }),
                },
                ...(body !== undefined && { body: JSON.stringify(body) }),
                redirect: 'manual',
                signal: AbortSignal.timeout(this.timeoutMs),
            })
            ok = response.ok
            status = response.status
            text = await response.text()
        } catch (error) {
            logger.error('Loop API request failed', {
                endpoint,
                reason: errorKind(error),
            })
            return unreachable
        }

        let json: unknown
        try {
            json = JSON.parse(text)
        } catch {
            json = undefined
        }

        const result = ok ? parse(json) : undefined
        if (result !== undefined) {
            return result
        }
        const error = ok ? httpError(status) : errorFromBody(status, json)
        // Loop answers a code that worked with this error
        if (error.error !== 'linked') {
            logger.error('Loop API request failed', {
                endpoint,
                status,
                error: error.error,
            })
        }
        return error
    }
}
