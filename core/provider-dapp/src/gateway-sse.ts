// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Emitted on the provider when the Wallet Gateway event stream drops and when
 * it comes back. This is not `statusChanged`: the wallet session is still
 * there, only the socket is gone, so dApps should not clear any state.
 */
export const STREAM_STATUS_EVENT = 'streamStatusChanged'

export type StreamStatusEvent = {
    /** Whether the event stream is currently open. */
    connected: boolean
    /** Whether the provider is still trying to reopen the stream. */
    reconnecting: boolean
}

/**
 * Returns the credential sent as the `token` query parameter when opening the
 * event stream. Called before every open, including reconnects.
 */
export type ResolveStreamCredential = () => Promise<string>

type SSEListener = (event: string, args: unknown[]) => void

const FORWARDED_EVENTS = [
    'accountsChanged',
    'statusChanged',
    'connected',
    'txChanged',
    'messageSignature',
] as const

// Sent by the gateway right before it ends the stream on logout.
const SESSION_ENDED_EVENT = 'sessionEnded'

const RECONNECT_BASE_MS = 1_000
const RECONNECT_MAX_MS = 30_000
// EventSource hides the status code. A stream that closes before it ever
// opened was refused (e.g. 401), and retrying a dead session forever is
// pointless, but a proxy can also refuse once during a deploy.
const MAX_REFUSED_OPENS = 3
const EVENT_SOURCE_CLOSED = 2

type GatewaySSE = {
    // connection identity: events endpoint + session token
    url: string
    token: string
    resolveCredential: ResolveStreamCredential | undefined
    listeners: Set<SSEListener>
    eventSource: EventSource | null
    lastEventId: string | undefined
    failures: number
    refused: number
    lost: boolean
    stopped: boolean
    retryTimer: ReturnType<typeof setTimeout> | undefined
}

// Maintain a global SSE connection in-memory to avoid multiple connections
// per DappAsyncProvider instance.
let connection: GatewaySSE | null = null

function parseSSEData(data: string): unknown[] {
    try {
        const parsed = JSON.parse(data)
        return Array.isArray(parsed) ? parsed : [parsed]
    } catch {
        return [data]
    }
}

function dispatch(conn: GatewaySSE, event: string, args: unknown[]): void {
    conn.listeners.forEach((listener) => {
        listener(event, args)
    })
}

function setStreamStatus(conn: GatewaySSE, status: StreamStatusEvent): void {
    dispatch(conn, STREAM_STATUS_EVENT, [status])
}

function stop(conn: GatewaySSE): void {
    conn.stopped = true
    clearTimeout(conn.retryTimer)
    conn.retryTimer = undefined
    conn.eventSource?.close()
    conn.eventSource = null
}

function open(conn: GatewaySSE): void {
    if (conn.stopped) return

    if (!conn.resolveCredential) {
        connect(conn, conn.token)
        return
    }

    conn.resolveCredential().then(
        (credential) => connect(conn, credential),
        (err) => {
            console.error('Error resolving the event stream credential:', err)
            retry(conn, false)
        }
    )
}

function connect(conn: GatewaySSE, credential: string): void {
    // the connection was replaced or stopped while resolving the credential
    if (conn.stopped || conn.eventSource) return

    const url = new URL(conn.url)
    url.searchParams.set('token', credential)
    // EventSource can't set headers, so the Last-Event-ID goes on the URL
    if (conn.lastEventId) url.searchParams.set('lastEventId', conn.lastEventId)

    const eventSource = new EventSource(url.toString())
    conn.eventSource = eventSource
    let opened = false

    const markOpen = () => {
        if (opened) return
        opened = true
        conn.failures = 0
        conn.refused = 0
        if (conn.lost) {
            conn.lost = false
            setStreamStatus(conn, { connected: true, reconnecting: false })
        }
    }

    const forward = (eventName: string) => (event: MessageEvent) => {
        if (conn.eventSource !== eventSource) return
        markOpen()
        if (event.lastEventId) conn.lastEventId = event.lastEventId
        dispatch(conn, eventName, parseSSEData(event.data))
    }

    eventSource.onopen = () => {
        if (conn.eventSource === eventSource) markOpen()
    }

    eventSource.onmessage = forward('message')
    for (const eventName of FORWARDED_EVENTS) {
        eventSource.addEventListener(eventName, forward(eventName))
    }

    eventSource.addEventListener(SESSION_ENDED_EVENT, () => {
        if (conn.eventSource !== eventSource) return
        // the gateway ended the session, there is nothing to reconnect to
        stop(conn)
    })

    eventSource.onerror = () => {
        if (conn.eventSource !== eventSource) return
        const refused =
            !opened && eventSource.readyState === EVENT_SOURCE_CLOSED
        // drop the dead socket ourselves instead of relying on the browser
        // retry, so the next open gets a fresh credential and the last id
        eventSource.close()
        conn.eventSource = null
        retry(conn, refused)
    }
}

function retry(conn: GatewaySSE, refused: boolean): void {
    if (conn.stopped) return

    conn.refused = refused ? conn.refused + 1 : 0
    if (conn.refused >= MAX_REFUSED_OPENS) {
        stop(conn)
        conn.lost = true
        setStreamStatus(conn, { connected: false, reconnecting: false })
        return
    }

    if (!conn.lost) {
        conn.lost = true
        setStreamStatus(conn, { connected: false, reconnecting: true })
    }

    const delay = Math.min(
        RECONNECT_BASE_MS * 2 ** conn.failures,
        RECONNECT_MAX_MS
    )
    conn.failures += 1
    conn.retryTimer = setTimeout(() => {
        conn.retryTimer = undefined
        open(conn)
    }, delay)
}

/**
 * Attach a listener to the shared Wallet Gateway event stream, opening it if
 * needed. The stream is shared while the endpoint and session token stay the
 * same, and listeners survive reconnects of the underlying socket.
 */
export function subscribeGatewaySSE(
    baseUrl: URL,
    token: string,
    listener: SSEListener,
    resolveCredential?: ResolveStreamCredential
): void {
    const url = new URL(
        'events',
        baseUrl.toString().replace(/\/?$/, '/')
    ).toString()

    if (connection && (token !== connection.token || url !== connection.url)) {
        stop(connection)
        connection = null
    }

    if (!connection) {
        connection = {
            url,
            token,
            resolveCredential,
            listeners: new Set(),
            eventSource: null,
            lastEventId: undefined,
            failures: 0,
            refused: 0,
            lost: false,
            stopped: false,
            retryTimer: undefined,
        }
        open(connection)
    } else if (connection.stopped) {
        // we gave up earlier, a new subscriber gets a fresh try
        connection.stopped = false
        connection.failures = 0
        connection.refused = 0
        open(connection)
    }

    connection.listeners.add(listener)
}
