// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    createHash,
    generateKeyPairSync,
    randomUUID,
    sign,
    type KeyObject,
} from 'node:crypto'
import {
    createServer,
    type IncomingHttpHeaders,
    type IncomingMessage,
    type Server,
    type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'

export const FAKE_API_KEY = 'loop_gw_fake'
export const LINK_URL = 'http://loop.test/gateway'
export const ISSUER = 'https://idp.example.com/a&b=c'

const API_PATH = '/api/v1/gateway-signer'
const CLAIM = /^[\x20-\x7e]{1,255}$/
const PARTY_NAME = /^[A-Za-z0-9:_ -]{1,185}$/
const LINK_CODE = /^LOOP-[A-Z2-7]{4}-[A-Z2-7]{4}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const ERRORS = {
    invalid_request: [400, 'Invalid request'],
    unauthorized: [401, 'Unauthorized'],
    forbidden: [403, 'Forbidden'],
    issuer_mismatch: [
        409,
        "This gateway's identity provider doesn't match the one set in Loop",
    ],
    link_required: [409, `Connect Loop first: ${LINK_URL}`],
    link_revoked: [409, `Loop link was revoked. Connect again: ${LINK_URL}`],
    already_linked: [409, 'This account is already linked to Loop'],
    invalid_code: [409, 'Unknown or expired Loop code'],
    key_approval_required: [409, `Open Loop to approve more keys: ${LINK_URL}`],
    key_unavailable: [409, "This key can't sign. Create the wallet again"],
    rate_limited: [429, 'Too many requests'],
    unavailable: [503, 'Loop signing is unavailable'],
} as const

type ErrorCode = keyof typeof ERRORS
type RequestStatus = 'pending' | 'signed' | 'rejected' | 'failed'

interface GatewayUser {
    subject: string
    issuer: string
}

interface FakeLink extends GatewayUser {
    id: string
    status: 'approved' | 'revoked'
    pool: number
}

interface FakeKey {
    id: string
    link: FakeLink
    name: string
    publicKey: string
    privateKey: KeyObject
    status: 'assigned' | 'abandoned' | 'disabled'
    partyId?: string
}

interface FakeRequest {
    id: string
    key: FakeKey
    kind: 'transaction' | 'topology'
    txHash: string
    status: RequestStatus
    signature?: string
}

export interface ReceivedRequest {
    method: string
    path: string
    rawQuery: string
    headers: IncomingHttpHeaders
    body: unknown
}

interface Reply {
    status: number
    body: string
    headers?: Record<string, string>
}

class Reject {
    readonly code: ErrorCode
    readonly description: string | undefined

    constructor(code: ErrorCode, description?: string) {
        this.code = code
        this.description = description
    }
}

const json = (status: number, body: unknown): Reply => ({
    status,
    body: JSON.stringify(body),
})

function canonicalBase64(value: unknown): Buffer | undefined {
    if (typeof value !== 'string' || value === '') return undefined
    const bytes = Buffer.from(value, 'base64')
    return bytes.toString('base64') === value ? bytes : undefined
}

function hashKind(txHash: unknown): FakeRequest['kind'] | undefined {
    const bytes = canonicalBase64(txHash)
    if (bytes?.length === 32) return 'transaction'
    if (bytes?.length === 34 && bytes[0] === 0x12 && bytes[1] === 0x20) {
        return 'topology'
    }
    return undefined
}

function isPartyName(name: string): boolean {
    return (
        PARTY_NAME.test(name) &&
        !name.includes('::') &&
        !name.startsWith(':') &&
        !name.endsWith(':')
    )
}

function fingerprint(publicKey: string): string {
    const prefix = Buffer.from([0, 0, 0, 12])
    const raw = Buffer.from(publicKey, 'base64')
    return (
        '1220' +
        createHash('sha256')
            .update(Buffer.concat([prefix, raw]))
            .digest('hex')
    )
}

function decodeStrict(raw: string, fields: string[]): Record<string, string> {
    let body: unknown
    try {
        body = JSON.parse(raw)
    } catch {
        throw new Reject('invalid_request')
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new Reject('invalid_request')
    }
    const decoded: Record<string, string> = {}
    for (const [field, value] of Object.entries(body)) {
        if (!fields.includes(field) || typeof value !== 'string') {
            throw new Reject('invalid_request')
        }
        decoded[field] = value
    }
    for (const field of fields) decoded[field] ??= ''
    return decoded
}

function requireUser(subject: string, issuer: string): GatewayUser {
    if (!CLAIM.test(subject) || !CLAIM.test(issuer)) {
        throw new Reject('invalid_request')
    }
    return { subject, issuer }
}

function queryUser(query: URLSearchParams): GatewayUser {
    const [subject, ...subjects] = query.getAll('subject')
    const [issuer, ...issuers] = query.getAll('issuer')
    if (subjects.length > 0 || issuers.length > 0) {
        throw new Reject('invalid_request')
    }
    return requireUser(subject ?? '', issuer ?? '')
}

const isUser = (link: FakeLink, { subject, issuer }: GatewayUser) =>
    link.subject === subject && link.issuer === issuer

export class FakeLoopServer {
    readonly received: ReceivedRequest[] = []
    enabled = true
    rateLimited = false
    linkMethod: 'oidc' | 'code' = 'oidc'

    private server: Server | undefined
    private links: FakeLink[] = []
    private keys: FakeKey[] = []
    private requests = new Map<string, FakeRequest>()
    private codes = new Set<string>()
    private nextReply: Reply | 'hang' | undefined

    get baseUrl(): string {
        const { port } = this.server!.address() as AddressInfo
        return `http://127.0.0.1:${port}`
    }

    async start(): Promise<void> {
        this.server = createServer((req, res) => void this.handle(req, res))
        await new Promise<void>((resolve) =>
            this.server!.listen(0, '127.0.0.1', resolve)
        )
    }

    async stop(): Promise<void> {
        this.server?.closeAllConnections()
        await new Promise<void>((resolve) =>
            this.server!.close(() => resolve())
        )
    }

    reset(): void {
        this.received.length = 0
        this.enabled = true
        this.rateLimited = false
        this.linkMethod = 'oidc'
        this.links = []
        this.keys = []
        this.requests.clear()
        this.codes.clear()
        this.nextReply = undefined
    }

    link(subject: string, pool = 3, issuer = ISSUER): void {
        this.links.push({
            id: randomUUID(),
            subject,
            issuer,
            status: 'approved',
            pool,
        })
    }

    revoke(subject: string): void {
        const link = this.latestLink({ subject, issuer: ISSUER })
        if (link) link.status = 'revoked'
    }

    grantKeys(subject: string): void {
        const link = this.approvedLink({ subject, issuer: ISSUER })
        if (link) link.pool += 3
    }

    issueCode(code: string): void {
        this.codes.add(code.replaceAll('-', '').slice(4))
    }

    disableKey(publicKey: string): void {
        const key = this.keys.find((k) => k.publicKey === publicKey)
        if (key) key.status = 'disabled'
    }

    approve(txId: string): void {
        const request = this.requests.get(txId)!
        request.status = 'signed'
        request.signature = sign(
            null,
            Buffer.from(request.txHash, 'base64'),
            request.key.privateKey
        ).toString('base64')
    }

    setStatus(txId: string, status: 'rejected' | 'failed'): void {
        const request = this.requests.get(txId)!
        request.status = status
        const { key } = request
        const openTopology = [...this.requests.values()].some(
            (r) =>
                r.key === key &&
                r.kind === 'topology' &&
                (r.status === 'pending' || r.status === 'signed')
        )
        if (
            request.kind === 'topology' &&
            key.status === 'assigned' &&
            !key.partyId &&
            !openTopology
        ) {
            key.status = 'abandoned'
        }
    }

    replyOnce(
        status: number,
        body: string,
        headers?: Record<string, string>
    ): void {
        this.nextReply = { status, body, ...(headers && { headers }) }
    }

    hangOnce(): void {
        this.nextReply = 'hang'
    }

    private latestLink(user: GatewayUser): FakeLink | undefined {
        return this.links.findLast((link) => isUser(link, user))
    }

    private approvedLink(user: GatewayUser): FakeLink | undefined {
        const link = this.latestLink(user)
        return link?.status === 'approved' ? link : undefined
    }

    private async handle(req: IncomingMessage, res: ServerResponse) {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(chunk as Buffer)
        const raw = Buffer.concat(chunks).toString('utf8')
        const url = new URL(req.url ?? '/', 'http://fake')
        let parsed: unknown = raw
        try {
            parsed = raw ? JSON.parse(raw) : undefined
        } catch {
            parsed = raw
        }
        this.received.push({
            method: req.method ?? '',
            path: url.pathname,
            rawQuery: url.search.slice(1),
            headers: req.headers,
            body: parsed,
        })

        const override = this.nextReply
        this.nextReply = undefined
        if (override === 'hang') return
        const reply = override ?? this.route(req.method ?? '', url, raw, req)
        res.writeHead(reply.status, {
            'Content-Type': 'application/json',
            ...reply.headers,
        })
        res.end(reply.body)
    }

    private route(
        method: string,
        url: URL,
        raw: string,
        req: IncomingMessage
    ): Reply {
        try {
            if (!this.enabled) throw new Reject('unavailable')
            if (req.headers.authorization !== `Bearer ${FAKE_API_KEY}`) {
                throw new Reject('unauthorized')
            }
            if (this.rateLimited) {
                return {
                    ...this.error(new Reject('rate_limited')),
                    headers: { 'Retry-After': '1' },
                }
            }
            const path = url.pathname.startsWith(API_PATH)
                ? url.pathname.slice(API_PATH.length)
                : url.pathname
            if (method === 'GET' && path === '/link') {
                return this.linkStatus(queryUser(url.searchParams))
            }
            if (method === 'POST' && path === '/keys') {
                return this.createKey(
                    decodeStrict(raw, ['subject', 'issuer', 'name'])
                )
            }
            if (method === 'GET' && path === '/keys') {
                return this.listKeys(queryUser(url.searchParams))
            }
            if (method === 'POST' && path === '/requests') {
                return this.createRequest(
                    decodeStrict(raw, [
                        'subject',
                        'issuer',
                        'public_key',
                        'tx',
                        'tx_hash',
                    ])
                )
            }
            const requestPath = /^\/requests\/([^/]+)$/.exec(path)
            if (method === 'GET' && requestPath) {
                return this.getRequest(
                    queryUser(url.searchParams),
                    decodeURIComponent(requestPath[1])
                )
            }
            return json(404, { error: 'not_found' })
        } catch (error) {
            if (error instanceof Reject) return this.error(error)
            return json(500, {
                error: 'internal_error',
                error_description: 'Internal error',
            })
        }
    }

    private error({ code, description }: Reject): Reply {
        const [status, text] = ERRORS[code]
        return json(status, {
            error: code,
            error_description: description ?? text,
        })
    }

    private requireIssuer({ issuer }: GatewayUser): void {
        if (this.linkMethod === 'oidc' && issuer !== ISSUER) {
            throw new Reject('issuer_mismatch')
        }
    }

    private linkStatus(user: GatewayUser): Reply {
        this.requireIssuer(user)
        const link = this.approvedLink(user)
        return json(200, {
            linked: link !== undefined,
            link_url: LINK_URL,
            accepts_code: this.linkMethod === 'code',
            key_available: link !== undefined && link.pool > 0,
        })
    }

    private createKey(body: Record<string, string>): Reply {
        const user = requireUser(body.subject, body.issuer)
        const name = body.name
        if (!isPartyName(name)) {
            throw new Reject('invalid_request', 'Invalid party name')
        }
        this.requireIssuer(user)

        if (this.linkMethod === 'code' && LINK_CODE.test(name.toUpperCase())) {
            if (this.approvedLink(user)) throw new Reject('already_linked')
            const code = name.toUpperCase().replaceAll('-', '').slice(4)
            if (!this.codes.delete(code)) throw new Reject('invalid_code')
            this.link(user.subject, 3, user.issuer)
            return json(409, {
                error: 'linked',
                error_description:
                    'Loop connected (u***@e***.com). Create your wallet again with the name you want.',
            })
        }

        const link = this.approvedLink(user)
        if (!link) {
            throw new Reject(
                this.latestLink(user)?.status === 'revoked'
                    ? 'link_revoked'
                    : 'link_required'
            )
        }

        let key = this.keys.find(
            (k) => k.link === link && k.name === name && k.status === 'assigned'
        )
        if (!key) {
            if (link.pool === 0) throw new Reject('key_approval_required')
            link.pool -= 1
            const { publicKey, privateKey } = generateKeyPairSync('ed25519')
            key = {
                id: randomUUID(),
                link,
                name,
                publicKey: publicKey
                    .export({ type: 'spki', format: 'der' })
                    .subarray(-32)
                    .toString('base64'),
                privateKey,
                status: 'assigned',
            }
            this.keys.push(key)
        }
        return json(200, {
            id: key.id,
            name: key.name,
            public_key: key.publicKey,
        })
    }

    private listKeys(user: GatewayUser): Reply {
        const link = this.approvedLink(user)
        const keys = this.keys
            .filter((k) => link && k.link === link && k.status === 'assigned')
            .map((k) => ({ id: k.id, name: k.name, public_key: k.publicKey }))
        return json(200, { keys })
    }

    private createRequest(body: Record<string, string>): Reply {
        const user = requireUser(body.subject, body.issuer)
        const publicKey = canonicalBase64(body.public_key)
        const kind = hashKind(body.tx_hash)
        if (publicKey?.length !== 32 || !kind || !canonicalBase64(body.tx)) {
            throw new Reject('invalid_request')
        }

        const key = this.keys.find((k) => k.publicKey === body.public_key)
        if (!key || !isUser(key.link, user)) throw new Reject('forbidden')
        if (key.link.status === 'revoked') throw new Reject('link_revoked')
        if (key.status !== 'assigned') throw new Reject('key_unavailable')
        if (kind === 'transaction' && !key.partyId) {
            throw new Reject('key_unavailable')
        }

        const existing = [...this.requests.values()].find(
            (r) =>
                r.key === key &&
                r.txHash === body.tx_hash &&
                (r.status === 'pending' || r.status === 'signed')
        )
        if (existing) {
            return json(200, { tx_id: existing.id, status: existing.status })
        }

        const request: FakeRequest = {
            id: randomUUID(),
            key,
            kind,
            txHash: body.tx_hash,
            status: 'pending',
        }
        this.requests.set(request.id, request)
        return json(200, { tx_id: request.id, status: request.status })
    }

    private getRequest(user: GatewayUser, txId: string): Reply {
        if (!UUID.test(txId)) throw new Reject('invalid_request')
        const request = this.requests.get(txId)
        if (!request || !isUser(request.key.link, user)) {
            throw new Reject('forbidden')
        }
        const { key } = request
        if (key.link.status === 'revoked') {
            return json(200, {
                tx_id: request.id,
                status: 'failed',
                public_key: key.publicKey,
            })
        }
        if (
            request.status === 'signed' &&
            request.kind === 'topology' &&
            key.status === 'assigned'
        ) {
            key.partyId ??= `${key.name}::${fingerprint(key.publicKey)}`
        }
        return json(200, {
            tx_id: request.id,
            status: request.status,
            public_key: key.publicKey,
            ...(request.status === 'signed' && {
                signature: request.signature,
            }),
        })
    }
}
