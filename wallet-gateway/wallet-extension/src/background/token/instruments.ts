// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type OffLedger,
    TokenStandardClient,
} from '@canton-network/core-token-standard'
import type { AccessTokenProvider } from '@canton-network/core-wallet-auth'
import type { RegistryInstrument } from '@canton-network/core-wallet-ui-components/react/token'
import { resolveCapabilities } from '@canton-network/wallet-sdk'

import { logger } from '@/shared/logger.ts'
import { registryUnreachableError } from '@/shared/registry-errors.ts'

type Instrument = OffLedger.MetadataV1.components['schemas']['Instrument']

const log = logger.getChild('registry')

// The client logs pino-style: fields first, then the message.
const clientLogger = {
    debug: (...args: unknown[]) => log.debug(String(args.at(-1))),
    info: (...args: unknown[]) => log.info(String(args.at(-1))),
    warn: (...args: unknown[]) => log.warn(String(args.at(-1))),
    error: (...args: unknown[]) => log.error(String(args.at(-1))),
}

// Registries are public, so the user's ledger token isn't sent to them.
const noAuth: AccessTokenProvider = {
    getAccessToken: async () => '',
    getAuthContext: async () => ({ accessToken: '', userId: '' }),
}

/** How long the wallet waits for a registry's metadata. */
const REGISTRY_INFO_TIMEOUT_MS = 10_000

const messageOf = (cause: unknown) =>
    cause instanceof Error ? cause.message : String(cause)

/**
 * The registry's admin party, which its instruments are looked up by.
 * Rejects with a `registry-unreachable` error when the request gets no
 * response, CORS and the deadline included, and with a plain `Error` when
 * the registry answers with an HTTP error or invalid metadata.
 */
export async function registryAdmin(registryUrl: string): Promise<string> {
    // Fetched directly: the token standard client neither takes a signal
    // nor keeps the HTTP status of an error. Its headers, though, so that
    // CORS treats this request as it treats the instrument requests.
    const url = `${registryUrl.replace(/\/+$/, '')}/registry/metadata/v1/info`
    const unreachable = (cause: unknown) =>
        registryUnreachableError(
            `Couldn't reach ${registryUrl}: ${
                cause instanceof DOMException && cause.name === 'TimeoutError'
                    ? `no answer within ${REGISTRY_INFO_TIMEOUT_MS / 1000} s`
                    : messageOf(cause)
            }`
        )
    let response: Response
    try {
        response = await fetch(url, {
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(REGISTRY_INFO_TIMEOUT_MS),
        })
    } catch (cause) {
        throw unreachable(cause)
    }
    if (!response.ok) {
        const status = `${response.status} ${response.statusText}`.trim()
        const text = (await response.text().catch(() => ''))
            .trim()
            .slice(0, 200)
        throw new Error(
            `The registry answered with HTTP ${status}${text ? `: ${text}` : ''}`
        )
    }
    let body: string
    try {
        body = await response.text()
    } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'TimeoutError') {
            throw unreachable(cause)
        }
        throw new Error(
            `The registry answered with unreadable metadata: ${messageOf(cause)}`,
            { cause }
        )
    }
    let adminId: unknown
    try {
        adminId = (JSON.parse(body) as { adminId?: unknown } | null)?.adminId
    } catch {
        throw new Error('The registry answered with invalid metadata: not JSON')
    }
    if (typeof adminId !== 'string' || adminId === '') {
        throw new Error(
            'The registry answered with invalid metadata: no admin party'
        )
    }
    return adminId
}

/** Every instrument a registry lists, across all pages. */
export async function registryInstruments(
    registryUrl: string
): Promise<RegistryInstrument[]> {
    const adminId = await registryAdmin(registryUrl)
    const client = new TokenStandardClient(registryUrl, clientLogger, noAuth)
    const instruments: Instrument[] = []
    let page = await client.get('/registry/metadata/v1/instruments')
    instruments.push(...page.instruments)
    while (page.nextPageToken) {
        page = await client.get('/registry/metadata/v1/instruments', {
            query: { pageToken: page.nextPageToken },
        })
        instruments.push(...page.instruments)
    }
    // The client doesn't check the response, and the pages render these
    // fields: a name or symbol that isn't a string falls back to the id,
    // as missing metadata does, and an entry without a string id is left
    // out.
    const text = (value: unknown, fallback: string) =>
        typeof value === 'string' ? value : fallback
    return instruments
        .filter((instrument) => typeof instrument.id === 'string')
        .map((instrument) => {
            const name = text(instrument.name, instrument.id)
            return {
                id: instrument.id,
                admin: adminId,
                registryUrl: new URL(registryUrl).href,
                displayName: name,
                name,
                symbol: text(instrument.symbol, instrument.id),
                decimals: instrument.decimals,
                paused: instrument.paused,
                ...(instrument.pauseInfo !== undefined && {
                    pauseInfo: instrument.pauseInfo,
                }),
                capabilities: resolveCapabilities({
                    supportedApis: instrument.supportedApis,
                }),
            }
        })
}
