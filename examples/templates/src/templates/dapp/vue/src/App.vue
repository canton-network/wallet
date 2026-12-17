<script setup lang="ts">
// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { TxChangedEvent } from '@canton-network/dapp-sdk'
import {
    Check,
    ChevronDown,
    CircleAlert,
    Copy,
    ExternalLink,
    LoaderCircle,
    LogOut,
    User,
    Wallet,
    X,
    Zap,
} from '@lucide/vue'
import { computed, onWatcherCleanup, ref, watch } from 'vue'

import Card from './Card.vue'
import Empty from './Empty.vue'
import { useWallet } from './useWallet.ts'

const {
    status,
    accounts,
    transactions,
    busy,
    error,
    connect,
    disconnect,
    openWallet,
    ping,
} = useWallet()

function dismissError() {
    error.value = null
}

watch(error, (current) => {
    if (!current) return
    const timeout = setTimeout(dismissError, 5000)
    onWatcherCleanup(() => clearTimeout(timeout))
})

/** The Basecoat badge variant that shows a transaction's status */
const statusVariant: Record<TxChangedEvent['status'], string> = {
    pending: 'outline',
    signed: 'secondary',
    executed: 'primary',
    failed: 'destructive',
}

const connected = computed(() => !!status.value?.connection.isConnected)

const copied = ref<string | null>(null)

function copy(partyId: string) {
    navigator.clipboard.writeText(partyId).then(
        () => (copied.value = partyId),
        () => (copied.value = null)
    )
}

watch(copied, (current) => {
    if (!current) return
    const timeout = setTimeout(() => (copied.value = null), 1500)
    onWatcherCleanup(() => clearTimeout(timeout))
})
</script>

<template>
    <header class="sticky top-0 z-10 border-b bg-background/70 backdrop-blur">
        <div class="mx-auto flex h-14 max-w-5xl items-center gap-3 px-6">
            <span
                class="bg-brand flex size-8 items-center justify-center rounded-lg text-white shadow-sm"
            >
                <Wallet class="size-4" />
            </span>
            <span class="font-semibold">Canton dApp</span>
            <span class="badge ms-auto" data-variant="outline">
                <span class="relative flex size-2">
                    <span
                        v-if="connected"
                        class="absolute size-full animate-ping rounded-full bg-emerald-500 opacity-75"
                    />
                    <span
                        class="relative size-2 rounded-full"
                        :class="
                            connected ? 'bg-emerald-500' : 'bg-muted-foreground'
                        "
                    />
                </span>
                {{ connected ? 'Connected' : 'Not connected' }}
            </span>
        </div>
    </header>
    <main class="mx-auto max-w-5xl px-6 py-10">
        <div v-if="status?.connection.isConnected" class="flex flex-col gap-6">
            <Card
                :description="`Connected to ${status.network?.networkId ?? 'an unknown network'} through ${status.provider.id ?? 'an unknown wallet'}.`"
            >
                <template #title>
                    Welcome
                    <span class="bg-brand bg-clip-text text-transparent">{{
                        status.session?.userId ?? ''
                    }}</span>
                </template>
                <template v-if="busy" #action>
                    <span class="badge" data-variant="secondary">
                        <LoaderCircle class="animate-spin" />
                        Waiting for wallet
                    </span>
                </template>
                <template #footer>
                    <button
                        class="btn"
                        :disabled="
                            busy ||
                            !accounts?.length ||
                            !accounts?.some((account) => account.primary)
                        "
                        @click="ping"
                    >
                        <Zap />
                        Ping
                    </button>
                    <button
                        class="btn"
                        data-variant="outline"
                        :disabled="busy"
                        @click="openWallet"
                    >
                        <ExternalLink />
                        Open wallet
                    </button>
                    <button
                        class="btn ms-auto"
                        data-variant="ghost"
                        :disabled="busy"
                        @click="disconnect"
                    >
                        <LogOut />
                        Disconnect
                    </button>
                </template>
            </Card>
            <div class="grid gap-6 md:grid-cols-2">
                <Card
                    title="Accounts"
                    :description="`${accounts?.length ?? 0} shared with this dApp`"
                >
                    <div v-if="accounts?.length" class="item-group">
                        <div
                            v-for="account in accounts"
                            :key="account.partyId"
                            class="item"
                            data-variant="outline"
                            data-size="sm"
                        >
                            <figure class="bg-muted size-8 rounded-full">
                                <User class="size-4" />
                            </figure>
                            <section class="min-w-0">
                                <h3 class="font-mono text-xs break-all">
                                    {{ account.partyId }}
                                </h3>
                            </section>
                            <aside>
                                <span v-if="account.primary" class="badge"
                                    >primary</span
                                >
                                <button
                                    type="button"
                                    class="btn"
                                    data-variant="ghost"
                                    data-size="icon-sm"
                                    :aria-label="
                                        copied === account.partyId
                                            ? 'Copied'
                                            : 'Copy party ID'
                                    "
                                    @click="copy(account.partyId)"
                                >
                                    <Check
                                        v-if="copied === account.partyId"
                                        class="text-emerald-500"
                                    />
                                    <Copy v-else />
                                </button>
                            </aside>
                        </div>
                    </div>
                    <Empty v-else title="No accounts">
                        The wallet hasn't shared any accounts yet.
                    </Empty>
                </Card>
                <Card
                    title="Transactions"
                    :description="`${transactions.length} this session`"
                >
                    <div v-if="transactions.length" class="accordion">
                        <details
                            v-for="(transaction, index) in transactions"
                            :key="transactions.length - index"
                        >
                            <summary class="gap-2">
                                <span class="flex min-w-0 items-center gap-2">
                                    <span
                                        class="badge"
                                        :data-variant="
                                            statusVariant[transaction.status]
                                        "
                                        >{{ transaction.status }}</span
                                    >
                                    <span class="truncate font-mono text-xs">{{
                                        transaction.commandId
                                    }}</span>
                                </span>
                                <ChevronDown />
                            </summary>
                            <pre
                                class="bg-muted overflow-x-auto rounded-md p-3 font-mono text-xs"
                            ><code>{{ JSON.stringify(transaction, undefined, 4) }}</code></pre>
                        </details>
                    </div>
                    <Empty v-else title="No transactions yet">
                        Select <strong>Ping</strong> to submit one.
                    </Empty>
                </Card>
            </div>
        </div>
        <Card
            v-else
            class="mx-auto mt-[10svh] max-w-md text-center"
            description="Connect a Canton wallet to see your accounts and submit your first transaction."
        >
            <template #title>
                <span
                    class="bg-brand bg-clip-text text-2xl font-semibold text-transparent"
                    >Build on Canton</span
                >
            </template>
            <template #footer>
                <button
                    class="btn w-full"
                    data-size="lg"
                    :disabled="busy"
                    @click="connect"
                >
                    <LoaderCircle v-if="busy" class="animate-spin" />
                    <Wallet v-else />
                    {{ busy ? 'Connecting…' : 'Connect wallet' }}
                </button>
            </template>
        </Card>
    </main>
    <Transition>
        <div
            v-if="error"
            class="fixed right-4 bottom-4 z-20 w-96 max-w-[calc(100%-2rem)]"
        >
            <div class="alert shadow-lg" data-variant="destructive">
                <CircleAlert />
                <h2>Something went wrong</h2>
                <section class="break-words">
                    <span role="alert">{{ error.message }}</span>
                </section>
                <footer>
                    <button
                        type="button"
                        class="btn"
                        data-variant="ghost"
                        data-size="icon-sm"
                        aria-label="Dismiss error"
                        @click="dismissError"
                    >
                        <X />
                    </button>
                </footer>
            </div>
        </div>
    </Transition>
</template>
