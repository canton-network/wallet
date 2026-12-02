// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import {
    type DocsPage,
    docsUrl,
    type NetworkFormDocsUrls,
    type PageHelp,
} from '@canton-network/core-wallet-ui-components'

const PARTIES_DOCS: DocsPage = 'docs/wallet-gateway/use/party-management.mdx'
const APPROVE_AND_SIGN_DOCS: DocsPage =
    'docs/wallet-gateway/use/approve-and-sign.mdx'
const NETWORKS_AND_IDENTITY_DOCS: DocsPage =
    'docs/wallet-gateway/operate/networks-and-identity.mdx'

/** What each page is for, shown next to its heading, and where the docs explain it */
export const PAGE_HELP = {
    login: {
        info: 'Choose the network you want to use, then log in to it. Your Wallet Gateway operator decides which networks you can choose.',
        docsUrl: docsUrl(PARTIES_DOCS, 'log-in'),
    },
    selfIssuedLogin: {
        info: 'This network logs you in without an OAuth provider. Your authentication party signs a short-lived access token, and the ledger accepts it because the party is linked to your user.',
        docsUrl: docsUrl(
            'docs/wallet-gateway/operate/self-issued-authentication.mdx',
            'wallet-gateway-ui'
        ),
    },
    parties: {
        info: 'A party is your identity on the Canton ledger. Its signing provider holds its key and signs for it.',
        docsUrl: docsUrl(PARTIES_DOCS),
    },
    createParty: {
        info: 'Creates a party on the current network. Its signing provider holds the key and signs for it.',
        docsUrl: docsUrl(PARTIES_DOCS, 'create-a-party'),
    },
    editParty: {
        info: 'Changes the key that signs transactions for this party. The party ID stays the same, and the ledger must already accept the new key for the party.',
        docsUrl: docsUrl(PARTIES_DOCS, 'change-the-signing-key-of-a-wallet'),
    },
    activities: {
        info: 'Transactions for your parties and their status. Open one to see its details.',
        docsUrl: docsUrl(PARTIES_DOCS, 'view-activities'),
    },
    approve: {
        info: 'Shows what a transaction does. Pending ones wait for you to approve or reject them.',
        docsUrl: docsUrl(APPROVE_AND_SIGN_DOCS),
    },
    signMessage: {
        info: "A message that a dApp asked you to sign with your party's key. Signing doesn't submit a transaction.",
        docsUrl: docsUrl(APPROVE_AND_SIGN_DOCS, 'sign-a-message'),
    },
    apiKeys: {
        info: 'API keys let your backend services submit transactions without someone approving each one. A key only works on the network you were connected to when you generated it.',
        docsUrl: docsUrl(
            'docs/wallet-gateway/automation/service-account-automations.mdx'
        ),
    },
    networks: {
        info: 'A network is a Canton validator that users can connect to through this Wallet Gateway.',
        docsUrl: docsUrl(NETWORKS_AND_IDENTITY_DOCS, 'networks'),
    },
    identityProviders: {
        info: 'An identity provider (IDP) decides how users log in to a network.',
        docsUrl: docsUrl(NETWORKS_AND_IDENTITY_DOCS, 'identity-providers'),
    },
    admin: {
        info: 'The Wallet Gateway version and notices about its configuration that need your attention.',
        docsUrl: docsUrl(
            'docs/wallet-gateway/operate/configure.mdx',
            'administration-page'
        ),
    },
} satisfies Record<string, PageHelp>

export const NETWORK_FORM_DOCS_URLS: NetworkFormDocsUrls = {
    auth: docsUrl(NETWORKS_AND_IDENTITY_DOCS, 'authentication-methods'),
    adminAuth: docsUrl(NETWORKS_AND_IDENTITY_DOCS, 'auth-vs-adminauth'),
    serviceAccountAuth: docsUrl(
        NETWORKS_AND_IDENTITY_DOCS,
        'service-account-automation-serviceaccountauth'
    ),
}
