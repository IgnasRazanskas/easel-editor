<script setup>
import { loading, state } from './game.js';
import Loading from './screens/Loading.vue';
import MainMenu from './screens/MainMenu.vue';
import Hud from './screens/Hud.vue';
</script>

<template>
  <!-- Hidden while a new scene loads. After an error the page shows the message instead. -->
  <div v-if="loading.started && !loading.error" v-show="!loading.active">
    <Hud v-if="state.playing" />
    <MainMenu v-else />
  </div>
  <!-- Last, so it covers the menu while it fades out. -->
  <Transition name="fade">
    <Loading v-if="loading.active" />
  </Transition>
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

:where(#game-ui) .panel {
  position: absolute;
  top: clamp(12px, 3vw, 32px);
  left: clamp(12px, 3vw, 32px);
  display: flex;
  box-sizing: border-box;
  max-width: calc(100% - 2 * clamp(12px, 3vw, 32px));
  overflow: auto;
  align-items: center;
  gap: 20px;
  padding: 10px 10px 10px 18px;
  border: 1px solid #ffffff24;
  border-radius: 16px;
  background: #101927ed;
  box-shadow: 0 6px 20px #0003;
}

#game-ui .fade-leave-active {
  transition: opacity 400ms ease;
}

#game-ui .fade-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  #game-ui .fade-leave-active {
    transition: none;
  }
}
</style>
