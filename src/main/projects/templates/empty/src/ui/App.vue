<script setup>
import { loading } from './game.js';
import Loading from './screens/Loading.vue';
</script>

<template>
  <!-- Hidden while a new scene loads. After an error the page shows the message instead. -->
  <div v-if="loading.started && !loading.error" v-show="!loading.active">
    <!-- Put your screens here, such as a menu. -->
  </div>
  <!-- Last, so it covers the screens while it fades out. -->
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
