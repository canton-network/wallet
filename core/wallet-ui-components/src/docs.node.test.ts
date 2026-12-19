// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { DOCS_PAGES } from './docs-pages.ts'
import { docsUrl } from './docs.ts'

const repoRoot = path.join(import.meta.dirname, '../../..')

// The heading ids docs.canton.network generates, e.g. `auth` vs `adminAuth` -> auth-vs-adminauth
const headingSlug = (heading: string) =>
    heading
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s/_-]/gu, '')
        .trim()
        .replace(/\s+/g, '-')

const headingSlugs = (page: string) =>
    [
        ...readFileSync(path.join(repoRoot, page), 'utf8').matchAll(
            /^#{1,6}\s+(.+)$/gm
        ),
    ].map(([, heading]) => headingSlug(heading!))

describe('docsUrl', () => {
    it('links a page by its path on the site from docs-sync.json', () => {
        expect(
            docsUrl('docs/wallet-gateway/use/party-management.mdx', 'log-in')
        ).toBe(
            'https://docs.canton.network/integrations/wallet-gateway/use/party-management#log-in'
        )
    })
})

// The pages are checked at compile time against docs-sync.json, their anchors here
const links = Object.entries(DOCS_PAGES).flatMap(([page, anchors]) =>
    anchors.map((anchor) => [page, anchor])
)

describe('docs links', () => {
    it.each(links)('%s has the heading %s', (page, anchor) => {
        expect(headingSlugs(page)).toContain(anchor)
    })
})
