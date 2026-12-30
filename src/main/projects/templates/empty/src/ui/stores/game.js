import { reactive } from 'vue';

/** What each game starts with, such as `{ score: 0 }`. */
export const newGame = () => ({});

export const game = reactive({ playing: false, ...newGame() });
