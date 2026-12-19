// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { LedgerTypes } from '@canton-network/core-ledger-client-types'
import type { DappSyncRpc } from '@canton-network/core-provider-dapp'
import type { Provider } from '@canton-network/core-splice-provider'
import type { TokenProviderConfig } from '@canton-network/core-wallet-auth'

import type { AllowedLogAdapters } from '../../logger/types.ts'
import type { AmuletNamespace } from '../../namespace/amulet/namespace.ts'
import type { EventsNamespace } from '../../namespace/events/namespace.ts'
import type { KeysNamespace } from '../../namespace/keys/index.ts'
import type { LedgerNamespace } from '../../namespace/ledger/index.ts'
import type { PartyNamespace } from '../../namespace/party/index.ts'
import type { TrafficAccountNamespace } from '../../namespace/traffic/index.ts'
import type { UserNamespace } from '../../namespace/user/index.ts'
import type { SDKUtilsNamespace } from '../../namespace/utils/index.ts'
import type { AssetNamespace, TokenNamespace } from '../../sdk.ts'
import type { SDKPlugin, SDKPluginContext } from '../plugin.ts'
import type { SynchronizerIdOption } from '../synchronizer.ts'
import type {
    AmuletConfig,
    AssetConfig,
    EventsConfig,
    TokenConfig,
    TrafficConfig,
} from './config.ts'

// SDK OPTIONS

/**
 * Options for configuring the Wallet SDK instance.
 *
 * @property logAdapter Optional. Specifies which logging adapter to use for SDK logs.
 *   Allows integration with different logging backends (e.g., 'console', 'pino', or a custom adapter - see {@link CustomLogAdapter}).
 *   If not provided, a default adapter (pino) is used. This enables customization of log output and integration
 *   with application-wide logging strategies.
 * @property synchronizerId Optional. The synchronizer every call defaults to, either as an id or as a
 *   selector over the connected synchronizers. Required when the participant is connected to more than
 *   one synchronizer and calls do not pass a synchronizerId of their own.
 */
export type BasicSDKOptions<L extends LedgerTypes> = Readonly<
    {
        websocketUrl?: URL | string // default to same host as ledgerClientUrl with ws protocol
        logAdapter?: AllowedLogAdapters
        synchronizerId?: SynchronizerIdOption
    } & (
        | { auth: TokenProviderConfig; ledgerClientUrl: URL | string }
        | {
              /**
               * A ledger provider, or a CIP-103 dApp provider, whose
               * `ledgerApi` method reaches the same Ledger API.
               */
              ledgerProvider: Provider<L> | Provider<DappSyncRpc>
          }
    )
>

export const EXTENDED_SDK_OPTION_KEYS = [
    'amulet',
    'token',
    'asset',
    'events',
    'traffic',
] as const

type EnforceKeys<
    K extends PropertyKey,
    T extends { [P in K | keyof T]: P extends K ? unknown : never },
> = T

export type ExtendedSDKOptions = EnforceKeys<
    (typeof EXTENDED_SDK_OPTION_KEYS)[number],
    Readonly<{
        amulet: AmuletConfig
        token: TokenConfig
        asset: AssetConfig
        events: EventsConfig
        traffic: TrafficConfig
    }>
>

export type SDKOptions<ExtendedItems extends keyof ExtendedSDKOptions = never> =
    BasicSDKOptions<LedgerTypes> & Pick<ExtendedSDKOptions, ExtendedItems>

// Helper type to extract which extended options are present in an options object
export type GetExtendedKeys<T> = {
    [K in keyof ExtendedSDKOptions]: K extends keyof T
        ? undefined extends T[K]
            ? never
            : K
        : never
}[keyof ExtendedSDKOptions]

// SDK INTERFACE

export type BasicSDKInterface<
    CurrentlyExtended extends keyof ExtendedSDKOptions = never,
> = Readonly<{
    keys: KeysNamespace
    ledger: LedgerNamespace
    party: PartyNamespace
    user: UserNamespace
    utils: SDKUtilsNamespace
    extend: <ExtendedItems extends keyof ExtendedSDKOptions>(
        config: Pick<ExtendedSDKOptions, ExtendedItems>
    ) => Promise<SDKInterface<ExtendedItems | CurrentlyExtended>>
    registerPlugins: <
        /**
         * @deprecated `Record<string, PluginConstructor>` is deprecated. Use `PluginConstructor[]` instead.
         */
        P extends
            | PluginConstructor<CurrentlyExtended>[]
            | Record<string, PluginConstructor<CurrentlyExtended>>,
    >(
        plugins: PluginRegistration<P>
    ) => SDKInterface<CurrentlyExtended> & RegisteredPlugins<P>
}>

export type ExtendedFullSDKInterface = Readonly<{
    amulet: AmuletNamespace
    token: TokenNamespace
    asset: AssetNamespace
    events: EventsNamespace
    traffic: TrafficAccountNamespace
}>

export type NullableExtendedFullSDKInterface = {
    [K in keyof ExtendedFullSDKInterface]: ExtendedFullSDKInterface[K] | null
}

export type ExtendedSDKInterface<
    ExtendedItems extends keyof ExtendedSDKOptions,
> = {
    [
        K in keyof Pick<ExtendedSDKOptions, ExtendedItems>
    ]: ExtendedFullSDKInterface[K]
}

export type SDKInterface<
    ExtendedItems extends keyof ExtendedFullSDKInterface = never,
> = BasicSDKInterface<ExtendedItems> & ExtendedSDKInterface<ExtendedItems>

export type OfflineSDKInterface = Readonly<{
    keys: KeysNamespace
    utils: SDKUtilsNamespace
}>

// PLUGINS

/**
 * A plugin class that can be registered on an SDK extended with
 * `ExtendedItems`. A plugin that uses an extended namespace, e.g.
 * `SDKPlugin<'name', 'token'>`, only registers on an SDK extended with it.
 */
export type PluginConstructor<
    ExtendedItems extends keyof ExtendedFullSDKInterface = never,
> = new (ctx: SDKPluginContext<ExtendedItems>) => SDKPlugin

/** Any plugin class, whatever namespaces it needs. */
type AnyPluginConstructor = PluginConstructor<keyof ExtendedFullSDKInterface>

/**
 * Represents the registration of plugins, either as an array of plugin constructors or as a record mapping names to plugin constructors.
 * Enforces use of SdkPlugin<'pluginName'> for plugins if used with array registration to enforce type safety.
 */
export type PluginRegistration<
    P extends AnyPluginConstructor[] | Record<string, AnyPluginConstructor>,
> = P &
    (P extends AnyPluginConstructor[]
        ? string extends InstanceType<P[number]>['name']
            ? never
            : unknown
        : unknown)

export type RegisteredPlugins<
    /**
     * @deprecated `Record<string, PluginConstructor>` is deprecated. Use `PluginConstructor[]` instead.
     */
    P extends AnyPluginConstructor[] | Record<string, AnyPluginConstructor> =
        AnyPluginConstructor[],
> = P extends AnyPluginConstructor[]
    ? {
          [K in InstanceType<P[number]>['name']]: Extract<
              InstanceType<P[number]>,
              { name: K }
          >
      }
    : P extends Record<string, AnyPluginConstructor>
      ? {
            [K in keyof P]: InstanceType<P[K]>
        }
      : never
