// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    isJsonRpcErrorLike,
    providerErrors,
    rpcErrors,
    toJsonRpcError,
} from '@canton-network/core-rpc-errors'
import {
    type RequestPayload,
    type ResponsePayload,
    type JsonRpcRequest,
    type SpliceMessage,
    WalletEvent,
    isSpliceMessageEvent,
    SuccessResponse,
    ErrorResponse,
    type JsonRpcResponse,
} from '@canton-network/core-types'

export const jsonRpcRequest = (
    id: string | number | null,
    payload: RequestPayload
): JsonRpcRequest => {
    return {
        jsonrpc: '2.0',
        id, // id should be set based on the request context
        ...payload,
    }
}

export const jsonRpcResponse = (
    id: string | number | null,
    payload: ResponsePayload
): JsonRpcResponse => {
    return {
        jsonrpc: '2.0',
        id, // id should be set based on the request context
        ...payload,
    }
}

/**
 * Handler for wallet-pushed JSON-RPC notifications (CIP-103 events such as
 * txChanged / accountsChanged / statusChanged / connected).
 */
export type NotificationHandler = (method: string, params?: unknown) => void

export interface RpcTransport {
    /** Rejects with a `JsonRpcError` when the wallet answers with an error. */
    submit: (payload: RequestPayload) => Promise<SuccessResponse>
    /**
     * Subscribes to wallet-pushed notifications, for transports that receive
     * them. Returns the unsubscribe function.
     */
    onNotification?: (handler: NotificationHandler) => () => void
}

export type WindowTransportOptions = {
    /**
     * Optional routing key for browser-extension messaging. When set, extensions
     * should ignore messages that do not match their own identifier.
     */
    target?: string | undefined
}

export class WindowTransport implements RpcTransport {
    private notificationHandlers = new Set<NotificationHandler>()
    private notificationListener: ((event: MessageEvent) => void) | undefined

    constructor(
        private win: Window,
        private options: WindowTransportOptions = {}
    ) {}

    /**
     * Subscribe to wallet-pushed JSON-RPC notifications: SPLICE_WALLET_REQUEST
     * frames with no `id` (JSON-RPC 2.0 §4.1). The window listener must be
     * always-on for the transport's lifetime — CIP-103 events arrive between
     * requests, where a per-request listener can never observe them.
     */
    onNotification = (handler: NotificationHandler): (() => void) => {
        this.notificationHandlers.add(handler)
        if (!this.notificationListener) {
            this.notificationListener = (event: MessageEvent) => {
                if (
                    !isSpliceMessageEvent(event) ||
                    event.data.type !== WalletEvent.SPLICE_WALLET_REQUEST
                ) {
                    return
                }
                // Requests submitted by this transport always carry a uuid id,
                // so an id-less request can only be a wallet-originated
                // notification — this also keeps the dApp's own outgoing
                // frames (posted to the same window) out of the event path.
                if (event.data.request.id != null) {
                    return
                }
                // Same gating as extension detection: a transport constructed
                // from an announced provider's routing key only accepts frames
                // stamped with that key, so multi-wallet pages do not
                // cross-deliver events between providers.
                if (
                    this.options.target &&
                    event.data.target !== this.options.target
                ) {
                    return
                }
                const { method, params } = event.data.request
                this.notificationHandlers.forEach((h) => h(method, params))
            }
            this.win.addEventListener('message', this.notificationListener)
        }
        return () => {
            this.notificationHandlers.delete(handler)
            // Drop the DOM listener with the last subscriber so an abandoned
            // transport leaves nothing attached to the window; a later
            // subscribe re-installs it.
            if (
                this.notificationHandlers.size === 0 &&
                this.notificationListener
            ) {
                this.win.removeEventListener(
                    'message',
                    this.notificationListener
                )
                this.notificationListener = undefined
            }
        }
    }

    submit = async (payload: RequestPayload) => {
        const message: SpliceMessage = {
            request: jsonRpcRequest(crypto.randomUUID(), payload),
            type: WalletEvent.SPLICE_WALLET_REQUEST,
            target: this.options.target,
        }

        this.win.postMessage(message, '*')

        return new Promise<SuccessResponse>((resolve, reject) => {
            const listener = (event: MessageEvent) => {
                if (
                    !isSpliceMessageEvent(event) ||
                    event.data.type !== WalletEvent.SPLICE_WALLET_RESPONSE ||
                    event.data.response.id !== message.request.id
                ) {
                    return
                }

                window.removeEventListener('message', listener)
                if ('error' in event.data.response) {
                    reject(toJsonRpcError(event.data.response.error))
                } else {
                    resolve(event.data.response)
                }
            }

            window.addEventListener('message', listener)
        })
    }

    submitResponse = (id: string | number | null, payload: ResponsePayload) => {
        const message: SpliceMessage = {
            response: jsonRpcResponse(id, payload),
            type: WalletEvent.SPLICE_WALLET_RESPONSE,
        }
        this.win.postMessage(message, '*')
    }
}

/** `data` of the error HttpTransport throws for an HTTP error response without a JSON-RPC error body */
export interface HttpErrorData {
    status: number
    body: string
}

export class HttpTransport implements RpcTransport {
    constructor(
        private url: URL,
        private accessToken?: string
    ) {}

    protected async handleErrorResponse(response: Response): Promise<never> {
        const body = await response.text()

        let parsedBody: unknown
        try {
            parsedBody = JSON.parse(body)
        } catch {
            // not JSON, fall back to the HTTP status below
        }
        const rpcError = ErrorResponse.safeParse(parsedBody)
        if (rpcError.success) {
            throw toJsonRpcError(rpcError.data.error)
        }

        const details = {
            message: response.statusText || `HTTP ${response.status}`,
            data: { status: response.status, body } satisfies HttpErrorData,
        }
        switch (response.status) {
            case 400:
                throw rpcErrors.invalidRequest(details)
            case 401:
            case 403:
                throw providerErrors.unauthorized(details)
            case 404:
                throw rpcErrors.resourceNotFound(details)
            case 413:
            case 429:
                throw rpcErrors.limitExceeded(details)
            case 408:
            case 502:
            case 503:
            case 504:
                throw rpcErrors.resourceUnavailable(details)
            default:
                throw rpcErrors.internal(details)
        }
    }

    async submit(payload: RequestPayload): Promise<SuccessResponse> {
        const request: JsonRpcRequest = {
            jsonrpc: '2.0',
            method: payload.method,
            params: payload.params,
            id: crypto.randomUUID(),
        }

        const header = this.accessToken
            ? { Authorization: `Bearer ${this.accessToken}` }
            : undefined

        const response = await fetch(this.url.href, {
            method: 'POST',
            headers: {
                ...header,
                Accept: 'application/json',
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(request),
        }).catch((error: unknown) => {
            // No response (offline, connection refused, CORS), like a 502 or 504.
            // fetch rejects with a TypeError, which a JSON-RPC error body can't carry.
            throw rpcErrors.resourceUnavailable({
                message: toJsonRpcError(error).message,
                data: { cause: error },
            })
        })

        if (!response.ok) {
            return this.handleErrorResponse(response)
        }

        const json = await response.json()
        const rpcError = ErrorResponse.safeParse(json)
        if (rpcError.success) {
            throw toJsonRpcError(rpcError.data.error)
        }

        return SuccessResponse.parse(json)
    }
}

export type CallbackTransportOptions = {
    /**
     * Answers a JSON-RPC request with a JSON-RPC response: `result` when the
     * wallet handled it (`null` for no value), `error` when it refused it.
     * No answer, or a rejection, means the wallet couldn't be reached, unless
     * it rejects with a JSON-RPC error, an object with a numeric `code`,
     * which the transport keeps. Any other answer rejects the request
     * with an internal error.
     */
    request: (request: JsonRpcRequest) => Promise<JsonRpcResponse | undefined>
    /**
     * Subscribes a handler to the wallet's notifications. Called once for
     * every `onNotification` call; the function it returns must stop
     * delivering to that handler. Without it, the transport has no
     * `onNotification`.
     */
    subscribe?: ((handler: NotificationHandler) => () => void) | undefined
}

/**
 * A transport over a function that answers JSON-RPC requests, for a page
 * that reaches its wallet through a channel of its own, such as a browser
 * extension's own pages, which reach its background over runtime messaging,
 * or a test double. It adds the request ids and, as the other transports
 * do, rejects with a `JsonRpcError`.
 */
export class CallbackTransport implements RpcTransport {
    readonly onNotification?: (handler: NotificationHandler) => () => void

    constructor(private readonly options: CallbackTransportOptions) {
        const { subscribe } = options
        if (subscribe) {
            this.onNotification = (handler) => subscribe.call(options, handler)
        }
    }

    submit = async (payload: RequestPayload): Promise<SuccessResponse> => {
        let response: unknown
        try {
            response = await this.options.request(
                jsonRpcRequest(crypto.randomUUID(), payload)
            )
        } catch (error) {
            if (isJsonRpcErrorLike(error)) throw toJsonRpcError(error)
            // As a failed fetch for HttpTransport: the wallet wasn't reached.
            const { message, data } = toJsonRpcError(error)
            throw rpcErrors.resourceUnavailable({ message, data })
        }
        if (response === undefined || response === null) {
            throw rpcErrors.resourceUnavailable('The wallet sent no response')
        }
        return toSuccessResponse(response)
    }
}

/**
 * The result of a JSON-RPC response, as `submit` resolves with it. Rejects
 * with the response's error, or with an internal error when `response` is
 * no JSON-RPC response: the wallet was reached but answered something else.
 */
const toSuccessResponse = (response: unknown): SuccessResponse => {
    if (typeof response === 'object' && response !== null) {
        if ('error' in response) {
            const errorResponse = ErrorResponse.safeParse(response)
            if (errorResponse.success) {
                throw toJsonRpcError(errorResponse.data.error)
            }
        } else if ('result' in response) {
            // JSON-RPC 2.0 requires `result` on success, `null` for no value.
            return { result: response.result }
        }
    }
    throw rpcErrors.internal({
        message: 'The wallet sent an invalid response',
        data: { response },
    })
}
