import { reactive } from 'vue';

/** What each game starts with. */
export const newGame = () => ({ turns: 0 });

export const game = reactive({ playing: false, ...newGame() });
