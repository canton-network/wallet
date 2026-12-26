<script setup lang="ts">
// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

defineProps<{ title?: string; description?: string }>()
</script>

<template>
    <div class="card">
        <header>
            <h2 class="truncate">
                <slot name="title">{{ title }}</slot>
            </h2>
            <p v-if="description">{{ description }}</p>
            <div v-if="$slots.action" class="card-action">
                <slot name="action" />
            </div>
        </header>
        <section v-if="$slots.default"><slot /></section>
        <footer v-if="$slots.footer" class="flex flex-wrap gap-2">
            <slot name="footer" />
        </footer>
    </div>
</template>
