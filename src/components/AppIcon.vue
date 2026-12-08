<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ name: string, icon?: string | null }>()
const failedIcon = ref<string | null>()
</script>

<template>
  <span class="app-icon" aria-hidden="true">
    <img v-if="icon && failedIcon !== icon" :key="icon" :src="icon" alt="" class="size-6 object-contain" @error="failedIcon = icon">
    <span v-else>{{ [...name.trim()][0] || '?' }}</span>
  </span>
</template>

<style scoped>
.app-icon {
  display: grid;
  flex: none;
  place-items: center;
  border: 1px solid hsl(var(--border));
  border-radius: calc(var(--radius) - 2px);
  background-color: hsl(var(--card));
  color: hsl(var(--card-foreground));
}
</style>
