<script setup>
import { state } from './game.js';
import MainMenu from './screens/MainMenu.vue';
import Hud from './screens/Hud.vue';
</script>

<template>
  <Hud v-if="state.playing" />
  <MainMenu v-else />
</template>

<style>
#game-ui {
  position: fixed;
  inset: 0;
  pointer-events: none;
  color: #f7faff;
  font:
    500 16px/1.3 system-ui,
    sans-serif;
}

#game-ui :is(button, input, select, textarea, label, a[href], [contenteditable], [data-ui]) {
  pointer-events: auto;
}

#game-ui .panel {
  position: absolute;
  top: clamp(12px, 3vw, 32px);
  left: clamp(12px, 3vw, 32px);
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 10px 10px 10px 18px;
  border: 1px solid #ffffff24;
  border-radius: 16px;
  background: #101927ed;
  box-shadow: 0 6px 20px #0003;
}
</style>
