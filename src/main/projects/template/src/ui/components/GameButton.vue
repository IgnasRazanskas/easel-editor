<template>
  <button type="button"><slot /></button>
</template>

<style scoped>
button {
  background: #9af4cd;
  color: #0c3028;
  font: inherit;
  font-weight: 700;
  padding: 10px 16px;
  border: none;
  border-radius: 9px;
  cursor: pointer;
}

button:hover {
  background: #cbffe9;
}

button:active {
  background: #65d8ad;
}

button:focus-visible {
  outline: 2px solid white;
  outline-offset: 3px;
}
</style>
