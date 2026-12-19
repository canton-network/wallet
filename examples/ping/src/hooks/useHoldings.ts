// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useAccounts, useConnection } from '@canton-network/dapp-sdk-react'
import * as walletSDK from '@canton-network/wallet-sdk'
import { useContext, useEffect, useState } from 'react'

import { ErrorContext } from '../ErrorContext.ts'

export function useHoldings(validatorUrl?: URL, registryUrl?: URL) {
    // oxlint-disable-next-line typescript/no-explicit-any
    const [holdings, setHoldings] = useState<any[]>()
    const { setErrorMsg } = useContext(ErrorContext)
    const { status, isConnected } = useConnection()
    const { primaryAccount } = useAccounts()
    const accessToken = status?.session?.accessToken ?? ''
    const partyId = primaryAccount?.partyId

    useEffect(() => {
        const ledgerProvider = window.canton
        if (
            !isConnected ||
            !partyId ||
            !validatorUrl ||
            !registryUrl ||
            !ledgerProvider
        ) {
            return
        }

        const listHoldings = async () => {
            try {
                const wallet = await walletSDK.SDK.create({
                    ledgerProvider,
                    token: {
                        validatorUrl,
                        auth: { method: 'static', token: accessToken },
                        registries: [new URL(registryUrl)],
                    },
                })
                return await wallet.token.v1.utxos.list({ partyId })
            } catch (err) {
                setErrorMsg('Failed to fetch holdings')
                console.error(err)
            }
        }

        void listHoldings().then((h) => h && setHoldings(h))
    }, [
        isConnected,
        accessToken,
        partyId,
        validatorUrl,
        registryUrl,
        setErrorMsg,
    ])

    return holdings
}
