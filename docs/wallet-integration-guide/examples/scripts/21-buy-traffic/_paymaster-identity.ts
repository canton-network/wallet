import type { PartyId } from '@canton-network/core-types'
import type { KeyPair } from '@canton-network/wallet-sdk'

/**
 * The paymaster LocalNet's participant trusts to credit traffic.
 *
 * The participant only credits `TrafficCreditReporter_PublishCredit` from the
 * paymasters in its `top-up.paymasters` config, so the party id has to be known
 * before LocalNet starts. An external party's id is `<hint>::<fingerprint of its
 * key>`, so a fixed key and hint fix it; `scripts/src/start-localnet.ts` lists
 * `paymasterPartyId`.
 *
 * A LocalNet-only key: it guards nothing.
 */
export const paymasterKeys: KeyPair = {
    publicKey: 'wSqt2tk61DbH0EHsBAYQlS6c7k8axBObvmS/pyO5kcQ=',
    privateKey:
        'ihFmb0hmxzAZ8yhixeFZ2LPE64K3BAVegLk8E9L8VZrBKq3a2TrUNsfQQewEBhCVLpzuTxrEE5u+ZL+nI7mRxA==',
}

export const paymasterPartyHint = 'traffic_paymaster'

export const paymasterPartyId: PartyId =
    'traffic_paymaster::1220313650fcfa8a3df4a1d087681311409972377d327af18281c371bc5c5e27c00c'
