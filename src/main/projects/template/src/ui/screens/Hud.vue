<script setup>
import GameButton from '../components/GameButton.vue';
import { backToMenu, state } from '../game.js';
</script>

<template>
  <div class="panel">
    <span
      >Turns <strong>{{ state.turns.toFixed(1) }}</strong></span
    >
    <GameButton @click="backToMenu">Menu</GameButton>
  </div>
</template>

<style scoped>
strong {
  margin-left: 6px;
  font-variant-numeric: tabular-nums;
  color: #9af4cd;
}
</style>
