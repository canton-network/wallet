// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { portfolioConfigSchema } from './src/lib/schemas'

const ROOT = path.resolve(import.meta.dirname, '../..')
const DOCS_DIR = path.join(ROOT, 'docs/dapp-building/examples/portfolio')
const VALIDATOR_URL = 'https://validator.example.invalid/api/validator'
const REGISTRY_URL = 'https://scan.example.invalid/registry/'

describe('Splice Portfolio network config', () => {
    const raw = JSON.parse(
        readFileSync(path.join(DOCS_DIR, 'config.json'), 'utf8')
    ) as unknown

    it('is one placeholder file for DevNet, TestNet, and MainNet', () => {
        const parsed = portfolioConfigSchema.parse(raw)

        expect(parsed.amulet.validatorUrl).toBe(VALIDATOR_URL)
        expect(parsed.token.validatorUrl).toBe(VALIDATOR_URL)
        expect(parsed.amulet.registry).toBe(REGISTRY_URL)
        expect(parsed.token.registries).toEqual([])
        expect(JSON.stringify(raw)).not.toMatch(/digitalasset\.com|canton\.network/)
        expect(raw).not.toHaveProperty('signingWorker')
    })

    it('omits a blank registry party id', () => {
        const parsed = portfolioConfigSchema.parse({
            amulet: {
                validatorUrl: VALIDATOR_URL,
                registry: REGISTRY_URL,
            },
            token: {
                validatorUrl: VALIDATOR_URL,
                registries: [
                    {
                        name: 'Example',
                        partyId: '',
                        url: 'https://registry.example.invalid/',
                    },
                ],
            },
        })

        expect(parsed.token.registries[0]?.partyId).toBeUndefined()
    })

    it('accepts a registry with only a url', () => {
        const parsed = portfolioConfigSchema.parse({
            amulet: {
                validatorUrl: VALIDATOR_URL,
                registry: REGISTRY_URL,
            },
            token: {
                validatorUrl: VALIDATOR_URL,
                registries: [{ url: 'https://registry.example.invalid/' }],
            },
        })

        expect(parsed.token.registries).toEqual([
            { url: 'https://registry.example.invalid/' },
        ])
    })

    it.each([null, {}, { amulet: {}, token: {} }])('rejects %j', (rawConfig) => {
        expect(portfolioConfigSchema.safeParse(rawConfig).success).toBe(false)
    })
})
