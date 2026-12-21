<script setup>
import { computed } from 'vue';
import { loading } from '../game.js';

const percent = computed(() => Math.round(loading.progress * 100));
// Nothing can be counted while the engine downloads.
const waiting = computed(() => loading.stage === 'engine');
</script>

<template>
  <div class="loading" :style="{ background: loading.background, '--accent': loading.accent }">
    <img v-if="loading.image" :src="loading.image" alt="" />
    <p>
      {{ loading.title }}
      <span v-if="!waiting">{{ percent }}%</span>
    </p>
    <div
      class="bar"
      :class="{ waiting }"
      role="progressbar"
      :aria-label="loading.title || 'Loading'"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="waiting ? undefined : percent"
    >
      <div :style="{ width: waiting ? '30%' : `${percent}%` }"></div>
    </div>
  </div>
</template>

<style scoped>
.loading {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
  text-align: center;
}

img {
  max-width: 80%;
  max-height: 50%;
}

p {
  margin: 0;
  font-size: 18px;
}

span {
  font-variant-numeric: tabular-nums;
  color: #c5d2e6;
}

.bar {
  width: min(320px, 80%);
  height: 6px;
  overflow: hidden;
  border-radius: 3px;
  background: #ffffff24;
}

.bar > div {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 200ms ease-out;
}

.waiting > div {
  animation: slide 1.2s ease-in-out infinite;
}

@keyframes slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(340%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .bar > div {
    transition: none;
  }

  .waiting > div {
    animation: none;
  }
}
</style>
