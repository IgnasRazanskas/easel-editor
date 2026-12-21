<script setup>
import { computed } from 'vue';
import GameButton from '../components/GameButton.vue';
import { backToMenu, locale, state, t } from '../game.js';

const number = computed(
  () =>
    new Intl.NumberFormat(locale.value, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
);
</script>

<template>
  <div class="panel">
    <div>
      {{ t('turns') }}
      <strong>{{ number.format(state.turns) }}</strong>
    </div>
    <GameButton @click="backToMenu">{{ t('menu') }}</GameButton>
  </div>
</template>

<style scoped>
strong {
  margin-left: 6px;
  font-variant-numeric: tabular-nums;
  color: #9af4cd;
}
</style>
