<script setup lang="ts">
// Copyright (c) 2025-2026 Digital Asset (Switzerland) GmbH and/or its affiliates. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Inbox } from '@lucide/vue'

defineProps<{ title: string }>()
</script>

<template>
    <div class="empty border">
        <header>
            <figure><Inbox /></figure>
            <h3>{{ title }}</h3>
            <p><slot /></p>
        </header>
    </div>
</template>
