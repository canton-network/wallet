// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ConfigSchema, defaultConfig } from './config.ts'
import type { Config } from './config.ts'

type FakeWallet = {
    providerId: string
    connects: boolean
    provider: {
        request: () => Promise<string>
        on: () => void
        emit: () => boolean
        removeListener: () => void
    }
}
type PickerEntry = { providerId: string }

const { discovered, pickWalletMock, fakeWallet } = vi.hoisted(() => ({
    discovered: [] as FakeWallet[],
    pickWalletMock: vi.fn(),
    fakeWallet: (providerId: string, connects = true): FakeWallet => ({
        providerId,
        connects,
        // Answers every request with its own id, so tests can tell which wallet a session talks to.
        provider: {
            request: async () => providerId,
            on: () => {},
            emit: () => false,
            removeListener: () => {},
        },
    }),
}))

// Connects to the one adapter given with skipPicker, or to whichever
// discovered wallet the picker returns.
vi.mock('@canton-network/dapp-sdk', () => ({
    DappSDK: class {
        #only: FakeWallet | undefined
        #connected: FakeWallet | undefined
        async init(options?: {
            defaultAdapters?: FakeWallet[]
            skipPicker?: boolean
        }) {
            if (options?.skipPicker) this.#only = options.defaultAdapters?.[0]
        }
        async connect() {
            if (this.#only) {
                if (!discovered.includes(this.#only)) {
                    throw new Error(
                        `Provider "${this.#only.providerId}" not found`
                    )
                }
                this.#connected = this.#only
            } else {
                const { providerId } = await pickWalletMock(
                    discovered.map((wallet) => ({
                        providerId: wallet.providerId,
                    }))
                )
                this.#connected = discovered.find(
                    (wallet) => wallet.providerId === providerId
                )
            }
            return { isConnected: this.#connected?.connects ?? false }
        }
        getConnectedProvider() {
            return this.#connected?.provider
        }
    },
    ExtensionAdapter: class {
        constructor({ providerId }: { providerId: string }) {
            return (
                discovered.find((wallet) => wallet.providerId === providerId) ??
                fakeWallet(providerId)
            )
        }
    },
    RemoteAdapter: class {
        constructor({ rpcUrl }: { rpcUrl: string }) {
            const wallet = fakeWallet(`remote:${rpcUrl}`)
            discovered.push(wallet)
            return wallet
        }
    },
}))

import { createSession } from './session.ts'

const manual = async () => {}
const extension = { type: 'extension', target: 'my-ext' } as const

function configWith(
    provider: Config['provider'],
    wrapper: Config['wrapper'] = { type: 'manual' }
): Config {
    return ConfigSchema.parse({ ...defaultConfig, provider, wrapper })
}

describe('createSession', () => {
    beforeEach(() => {
        discovered.splice(
            0,
            discovered.length,
            fakeWallet('browser:ext:my-ext'),
            fakeWallet('browser:ext:other')
        )
        pickWalletMock.mockReset()
    })

    it('connects to the configured extension', async () => {
        const session = await createSession(configWith(extension), manual)
        await expect(session.request({ method: 'status' })).resolves.toBe(
            'browser:ext:my-ext'
        )
    })

    it('fails when no discovered wallet matches the extension target', async () => {
        await expect(
            createSession(
                configWith({ type: 'extension', target: 'missing' }),
                manual
            )
        ).rejects.toThrow('Provider "browser:ext:missing" not found')
    })

    it('connects to the configured remote gateway', async () => {
        const session = await createSession(
            configWith({ type: 'remote', url: 'http://localhost:3030' }),
            manual
        )
        await expect(session.request({ method: 'status' })).resolves.toBe(
            'remote:http://localhost:3030'
        )
    })

    it('connects to the wallet chosen in the picker', async () => {
        pickWalletMock.mockImplementation(async (entries: PickerEntry[]) =>
            entries.find((entry) => entry.providerId === 'browser:ext:other')
        )
        const session = await createSession(
            configWith({ type: 'picker' }),
            manual
        )
        await expect(session.request({ method: 'status' })).resolves.toBe(
            'browser:ext:other'
        )
    })

    it('fails when the wallet does not establish a connection', async () => {
        discovered.push(fakeWallet('browser:ext:refusing', false))
        await expect(
            createSession(
                configWith({ type: 'extension', target: 'refusing' }),
                manual
            )
        ).rejects.toThrow('Wallet setup did not establish a connection')
    })

    it('asks the tester for wallet actions with the manual wrapper', async () => {
        const handler = vi.fn(async () => {})
        const session = await createSession(configWith(extension), handler)
        await session.test_approveConnect()
        expect(handler).toHaveBeenCalledWith(
            expect.objectContaining({ method: 'connect', decision: 'approve' }),
            expect.any(AbortSignal)
        )
    })
})
