<script setup>
import { t } from '../game.js';
</script>

<template>
  <div class="crosshair"></div>
  <p>{{ t('controls') }}</p>
</template>

<style scoped>
.crosshair {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 6px;
  height: 6px;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: white;
  box-shadow: 0 0 3px #000a;
}

p {
  position: absolute;
  bottom: 16px;
  left: 0;
  right: 0;
  margin: 0;
  font-size: 14px;
  text-align: center;
  text-shadow: 0 1px 3px #000c;
}
</style>
