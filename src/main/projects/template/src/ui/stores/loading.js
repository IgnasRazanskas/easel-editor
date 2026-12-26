import { reactive } from 'vue';

// What the loading screen shows. index.js fills it in from Game Settings and the
// loading events of the game. Screens read it as `loading` from game.js.
export const loading = reactive({
  // True until the game has started, and again while it goes to another scene.
  active: true,
  // True once the game has started. Then App.vue shows the menus.
  started: false,
  // The scene that a running game goes to, such as 'scenes/Arena.scene.json', or ''
  // while the game starts. Use it to show something else for a new scene.
  scene: '',
  // 'engine' while the engine downloads, then 'assets', 'scripts' and 'scene'.
  stage: 'engine',
  // Share done, from 0 to 1. Stays 0 while the engine downloads.
  progress: 0,
  // Steps done and in all: one per preloaded file, one per script and one for the scene.
  // For a new scene, one per file that it needs and one for the scene.
  done: 0,
  total: 0,
  // The file or script that finished last.
  file: '',
  // Game Settings ▸ Loading. `image` is a URL, or '' for none.
  title: 'Loading…',
  image: '',
  background: '#111214',
  accent: '#3b82f6',
  // Why the game could not start, or ''.
  error: '',
});
