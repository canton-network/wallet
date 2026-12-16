// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { browser } from 'wxt/browser'

/** The match pattern for the host of `url`, or nothing for a URL that isn't http or https. */
function hostPattern(url: string): string | undefined {
    if (!URL.canParse(url)) return undefined
    const { protocol, hostname } = new URL(url)
    if (protocol !== 'http:' && protocol !== 'https:') return undefined
    return `${protocol}//${hostname}/*`
}

/**
 * Asks the user to let the wallet reach the hosts of `urls`, and skips
 * those that aren't http or https URLs. Resolves whether the user allowed
 * it. Call it before any `await` in an event handler, because Chrome only
 * shows the prompt during a user gesture. Rejects when a host isn't one the
 * extension may ask for (see `optional_host_permissions`).
 */
export function requestHostAccess(urls: string[]): Promise<boolean> {
    const origins = [...new Set(urls.flatMap((url) => hostPattern(url) ?? []))]
    if (origins.length === 0) return Promise.resolve(true)
    return browser.permissions.request({ origins })
}
