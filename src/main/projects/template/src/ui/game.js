import { readonly } from 'vue';
import { game } from './stores/game.js';

// Scripts write the store. Screens read state and call the actions below.
export { game };
export const state = readonly(game);

export function startGame() {
  game.turns = 0;
  game.playing = true;
}

export function backToMenu() {
  game.playing = false;
}
