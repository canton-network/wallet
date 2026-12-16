// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type * as sdk from '@canton-network/dapp-sdk'
import {
    useAccountsChanged,
    useStatusChanged,
    useTxChanged,
} from '@canton-network/dapp-sdk-react'
import { useState } from 'react'

import { prettyjson } from '../utils.ts'

type PostEvent =
    | { type: 'TxChanged'; event: sdk.dappAPI.TxChangedEvent; timestamp: Date }
    | {
          type: 'StatusChanged'
          event: sdk.dappAPI.StatusEvent
          timestamp: Date
      }
    | {
          type: 'AccountsChanged'
          event: sdk.dappAPI.AccountsChangedEvent
          timestamp: Date
      }

export function PostEvents() {
    const [events, setEvents] = useState<PostEvent[]>([])
    const add = (event: PostEvent) => setEvents((prev) => [event, ...prev])

    useTxChanged((event) =>
        add({ type: 'TxChanged', event, timestamp: new Date() })
    )
    useStatusChanged((event) =>
        add({ type: 'StatusChanged', event, timestamp: new Date() })
    )
    useAccountsChanged((event) =>
        add({ type: 'AccountsChanged', event, timestamp: new Date() })
    )
    const providerAvailable = window.canton

    const getEventColor = (type: string) => {
        switch (type) {
            case 'TxChanged':
                return '#0ff'
            case 'StatusChanged':
                return '#f0f'
            case 'AccountsChanged':
                return '#ff0'
            default:
                return '#fff'
        }
    }

    return (
        providerAvailable && (
            <div>
                <h2>Post Events</h2>
                {events.length === 0 ? (
                    <i>No post events received yet.</i>
                ) : (
                    <div>
                        <p>Total events received: {events.length}</p>
                        <div className="terminal-display">
                            <pre>
                                {events.map((item, index) => (
                                    <div key={index} className="terminal-item">
                                        <div
                                            style={{
                                                color: getEventColor(item.type),
                                                marginBottom: '4px',
                                            }}
                                        >
                                            Event #{events.length - index} -{' '}
                                            {item.type} (
                                            {item.timestamp.toLocaleTimeString()}
                                            )
                                        </div>
                                        {prettyjson(item.event)}
                                    </div>
                                ))}
                            </pre>
                        </div>
                    </div>
                )}
            </div>
        )
    )
}
