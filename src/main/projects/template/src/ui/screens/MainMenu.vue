<script setup>
import GameButton from '../components/GameButton.vue';
import { startGame } from '../game.js';
</script>

<template>
  <section class="panel" data-ui>
    <h1>
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
        <circle cx="16" cy="16" r="9" fill="currentColor" />
        <ellipse
          cx="16"
          cy="16"
          rx="16"
          ry="5"
          transform="rotate(-35 16 16)"
          stroke="#9af4cd"
          stroke-width="2"
          fill="none"
        />
      </svg>
      Orbit
    </h1>
    <GameButton @click="startGame">Start game</GameButton>
  </section>
</template>

<style scoped>
h1 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 22px;
  margin: 0;
}
</style>
