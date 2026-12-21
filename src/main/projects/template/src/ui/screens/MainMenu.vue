<script setup>
import GameButton from '../components/GameButton.vue';
import { languages, locale, setLocale, startGame, t } from '../game.js';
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
      {{ t('title') }}
    </h1>
    <GameButton @click="startGame">{{ t('startGame') }}</GameButton>
    <label>
      {{ t('language') }}
      <select :value="locale" @change="setLocale($event.target.value)">
        <option v-for="language in languages" :key="language.code" :value="language.code">
          {{ language.name }}
        </option>
      </select>
    </label>
  </section>
</template>

<style scoped>
section.panel {
  display: grid;
  grid-template-columns: 1fr auto;
  row-gap: 12px;
  padding: 14px;
}

label {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid #ffffff24;
  padding-top: 10px;
  font-size: 14px;
  color: #c5d2e6;
}

select {
  color-scheme: dark;
  font: inherit;
  color: white;
  background: #243248;
  padding: 5px 8px;
  border: none;
  border-radius: 6px;
}

h1 {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 22px;
  margin: 0;
}
</style>
