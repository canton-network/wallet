// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The docs pages in this repo that the UI links to, with the slugs of the
 * headings it links to. See docs/README.md.
 */
export const DOCS_PAGES = {
    'docs/dapp-sdk/wallet-providers/remote-wallet.mdx': [],
    'docs/wallet-gateway/automation/service-account-automations.mdx': [],
    'docs/wallet-gateway/operate/configure.mdx': ['administration-page'],
    'docs/wallet-gateway/operate/networks-and-identity.mdx': [
        'networks',
        'identity-providers',
        'login-prompt',
        'authentication-methods',
        'auth-vs-adminauth',
        'service-account-automation-serviceaccountauth',
        'self_signed',
    ],
    'docs/wallet-gateway/operate/self-issued-authentication.mdx': [
        'wallet-gateway-ui',
    ],
    'docs/wallet-gateway/operate/troubleshooting.mdx': ['dapp-blocked-by-cors'],
    'docs/wallet-gateway/operate/signing-providers.mdx': [
        'internal',
        'participant',
        'fireblocks',
        'blockdaemon',
        'dfns',
        'securosys',
        'bitgo',
        'dsrv',
        'privy',
    ],
    'docs/wallet-gateway/use/approve-and-sign.mdx': ['sign-a-message'],
    'docs/wallet-gateway/use/party-management.mdx': [
        'log-in',
        'create-a-party',
        'change-the-signing-key-of-a-wallet',
        'view-activities',
    ],
} as const satisfies Record<string, readonly string[]>
