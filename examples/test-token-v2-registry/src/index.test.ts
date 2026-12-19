// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from 'vitest'

import { mock } from './__tests__/mocks.ts'
import { stopRegistry } from './index.ts'

const mocks = vi.hoisted(() => {
    const use = vi.fn().mockReturnThis()
    const close = vi.fn()
    const address = vi.fn(() => ({
        address: '::',
        family: 'IPv6',
        port: 5634,
    }))
    const listen = vi.fn((_port: number, callback: () => void) => {
        queueMicrotask(callback)
        return { close, address }
    })
    const json = vi.fn()

    const expressFactory = vi.fn(() => ({
        use,
        listen,
    }))

    const upload = vi.fn()

    return {
        use,
        close,
        address,
        listen,
        json,
        expressFactory,
        upload,
    }
})

vi.mock('./common/state.ts', async () => {
    const { mock: importedMock } = await import('./__tests__/mocks.ts')

    return importedMock.state
})

vi.mock('express', () => {
    const defaultFn = () => mocks.expressFactory()
    defaultFn.json = mocks.json
    return {
        default: defaultFn,
    }
})

vi.mock('./api/metadata/index.ts', () => ({
    default: 'metadataRouter',
}))

vi.mock('./api/transfer-instruction/index.ts', () => ({
    default: 'transferInstructionRouter',
}))

vi.mock('./api/allocation/index.ts', () => ({
    default: 'allocationRouter',
}))

vi.mock('./api/allocation-instruction/index.ts', () => ({
    default: 'allocationInstructionRouter',
}))

vi.mock('./api/utilities/index.ts', () => ({
    default: 'utilitiesRouter',
}))

vi.mock('@canton-network/core-splice-codegen', () => ({
    TestTokenV2: {
        DAR: { packageId: 'test-token' },
        utils: {
            readDar: () => new Uint8Array(),
        },
    },
}))

vi.mock('./common/defaultSdk.ts', () => ({
    default: { ledger: { dar: { upload: mocks.upload } } },
}))

describe('entry file', () => {
    it("shouldn't do anything when stopRegistry is called without startRegistry", async () => {
        stopRegistry()
        expect(mock.state.RegistryState.instance.reset).not.toHaveBeenCalled()
        expect(mocks.close).not.toHaveBeenCalled()
    })

    it('should initialize the app and start listening', async () => {
        const { startRegistry } = await import('./index.ts')

        const port = await startRegistry({
            port: 1111,
        })

        expect(port).toBe(5634)
        expect(mock.state.RegistryState.instantiate).toHaveBeenCalledOnce()
        expect(mock.state.RegistryState.instantiate).toHaveBeenCalledWith({
            port: 1111,
        })

        expect(mocks.json).toHaveBeenCalledOnce()
        expect(mocks.use).toHaveBeenCalledTimes(8)
        expect(mocks.listen).toHaveBeenCalledOnce()
        expect(mocks.listen).toHaveBeenCalledWith(5634, expect.any(Function))
        expect(mocks.upload).not.toHaveBeenCalled()
    })

    it('should return and store the port assigned by the server', async () => {
        const { startRegistry } = await import('./index.ts')
        mocks.address.mockReturnValueOnce({
            address: '::',
            family: 'IPv6',
            port: 49152,
        })

        const port = await startRegistry({ port: 0 })

        expect(port).toBe(49152)
        expect(mock.state.RegistryState.instance.port).toBe(port)
    })

    it('should properly close the server', async () => {
        const { startRegistry, stopRegistry } = await import('./index.ts')

        await startRegistry()

        expect(mocks.close).not.toHaveBeenCalled()

        stopRegistry()

        expect(mock.state.RegistryState.instance.reset).toHaveBeenCalledOnce()
        expect(mocks.close).toHaveBeenCalledOnce()
    })

    it('should pass empty config when no config is provided', async () => {
        const { startRegistry } = await import('./index.ts')

        await startRegistry()

        expect(mock.state.RegistryState.instantiate).toHaveBeenCalledWith({})
    })

    it('should setup middleware in correct order', async () => {
        const { startRegistry } = await import('./index.ts')

        await startRegistry()

        const routerCallOrder = mocks.use.mock.calls
            .map((call) => call[0])
            .filter((arg): arg is string => typeof arg === 'string')
        expect(routerCallOrder).toEqual([
            'metadataRouter',
            'transferInstructionRouter',
            'allocationRouter',
            'allocationInstructionRouter',
            'utilitiesRouter',
        ])
        expect(typeof mocks.use.mock.calls.at(-1)?.[0]).toBe('function')
    })
})
