// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { KeyPair } from '@canton-network/core-signing-scheme'
import type { PartyId } from '@canton-network/core-types'

/**
 * The paymaster the purchase integration test sells traffic through.
 *
 * Canton's built-in TEA credits a `TrafficCreditReporter_PublishCredit` only
 * when the reporter's paymaster is listed in the participant's static
 * `traffic-enforcement-server.top-up.paymasters` config, so the paymaster's
 * party id has to be known before LocalNet starts. An external party's id is
 * `<hint>::<fingerprint of its public key>`, so a fixed key and hint pin it
 * down; `scripts/src/start-localnet.ts` lists `trafficPaymasterPartyId`.
 *
 * LocalNet-only test key: it guards nothing of value.
 */
export const trafficPaymasterKeys: KeyPair = {
    publicKey: 'wSqt2tk61DbH0EHsBAYQlS6c7k8axBObvmS/pyO5kcQ=',
    privateKey:
        'ihFmb0hmxzAZ8yhixeFZ2LPE64K3BAVegLk8E9L8VZrBKq3a2TrUNsfQQewEBhCVLpzuTxrEE5u+ZL+nI7mRxA==',
}

export const trafficPaymasterPartyHint = 'traffic_paymaster'

/** Must match the paymaster `scripts/src/start-localnet.ts` configures. */
export const trafficPaymasterPartyId: PartyId =
    'traffic_paymaster::1220313650fcfa8a3df4a1d087681311409972377d327af18281c371bc5c5e27c00c'
