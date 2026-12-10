// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useRef, useState } from 'react'

import { toError } from './errors.ts'

/** A call to the wallet, and the state of its last run. */
export interface AsyncAction<TParams, TData> {
    /** Runs the call. Errors go to `error` only. */
    mutate: (params: TParams) => void
    /** Runs the call, and resolves or rejects with its result. */
    mutateAsync: (params: TParams) => Promise<TData>
    /** The result of the last run, if it succeeded. */
    data: TData | undefined
    /** The error of the last run, if it failed. */
    error: Error | undefined
    isPending: boolean
    /** Clears `data` and `error`, and ignores a run still in progress. */
    reset: () => void
}

interface RunState<TData> {
    data: TData | undefined
    error: Error | undefined
    isPending: boolean
}

const idle = { data: undefined, error: undefined, isPending: false }

/**
 * Tracks the last run of `run`. A run that a later run or `reset()`
 * replaced doesn't change the state when it settles.
 */
export function useAsyncAction<TParams, TData>(
    run: (params: TParams) => Promise<TData>
): AsyncAction<TParams, TData> {
    const [state, setState] = useState<RunState<TData>>(idle)
    const lastRun = useRef(0)

    const mutateAsync = useCallback(
        async (params: TParams) => {
            const id = ++lastRun.current
            setState({ data: undefined, error: undefined, isPending: true })
            try {
                const data = await run(params)
                if (id === lastRun.current) {
                    setState({ data, error: undefined, isPending: false })
                }
                return data
            } catch (error) {
                if (id === lastRun.current) {
                    setState({
                        data: undefined,
                        error: toError(error),
                        isPending: false,
                    })
                }
                throw error
            }
        },
        [run]
    )

    const mutate = useCallback(
        (params: TParams) => {
            mutateAsync(params).catch(() => {})
        },
        [mutateAsync]
    )

    const reset = useCallback(() => {
        lastRun.current++
        setState(idle)
    }, [])

    return { ...state, mutate, mutateAsync, reset }
}
