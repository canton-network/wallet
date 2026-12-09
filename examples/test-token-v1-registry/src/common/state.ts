// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { SDKInterface } from '@canton-network/wallet-sdk'

import defaultSdk from './defaultSdk.ts'

export interface RegistryConfig {
    sdk: SDKInterface
    synchronizerId: string
    operator: {
        party: string
        keys: Awaited<ReturnType<SDKInterface['keys']['generate']>>
    }
    port: number
    logger: Console
}

const createDefaultConfig = async (): Promise<RegistryConfig> => ({
    sdk: defaultSdk,
    synchronizerId: '',
    operator: {
        party: '',
        keys: await defaultSdk.keys.generate({ algorithm: 'ed25519' }),
    },
    port: 0,
    logger: console,
})

export const defaultConfig: RegistryConfig = await createDefaultConfig()
const copyConfig = (config: RegistryConfig): RegistryConfig => ({
    ...config,
    operator: {
        ...config.operator,
        keys: { ...config.operator.keys },
    },
})

export class RegistryState implements RegistryConfig {
    protected constructor(
        defaults: RegistryConfig,
        private config: Partial<RegistryConfig>
    ) {
        Object.assign(this, defaults, config)
    }
    sdk!: RegistryConfig['sdk']
    synchronizerId!: RegistryConfig['synchronizerId']
    operator!: RegistryConfig['operator']
    port!: RegistryConfig['port']
    logger!: RegistryConfig['logger']

    private static _instance: RegistryState | null = null

    public static get instance() {
        if (!this._instance) throw new Error('must be instantiated first')
        return this._instance
    }

    public static async instantiate(config: Partial<RegistryConfig>) {
        this._instance = new RegistryState(await createDefaultConfig(), config)
        if (!config.operator?.party) {
            const result = await this._instance.sdk.party.external
                .create(this._instance.operator.keys.publicKey, {
                    partyHint: 'operator',
                })
                .sign(this._instance.operator.keys.privateKey)
                .execute()

            this._instance.operator.party = result.partyId
        }
    }

    public reset() {
        Object.assign(this, copyConfig(defaultConfig))
    }
}
