import type { SceneIconName } from '../../../shared/object-looks';
import { svg } from './dom';

const attrs =
  'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"';

const markup = {
  gameObject: `<svg ${attrs}><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6"/></svg>`,
  prefab: `<svg ${attrs}><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z" fill="currentColor" fill-opacity=".35"/><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6"/></svg>`,
  prefabVariant: `<svg ${attrs}><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6"/><path d="M2.5 7.5 8 10.7M2.5 9.5 8 12.7" stroke-width="1"/></svg>`,
  file: `<svg ${attrs}><path d="M3.5 1.8h6L13 5.3v8.9H3.5z"/><path d="M9.5 1.8v3.5H13"/></svg>`,
  scene: `<svg ${attrs}><path d="M2 12.5 6 5l3 4.5 2-3 3 6z"/></svg>`,
  material: `<svg ${attrs}><circle cx="8" cy="8" r="6" fill="currentColor" fill-opacity=".35"/><path d="M4.8 6.8A3.8 3.8 0 0 1 7.4 4.4"/></svg>`,
  postProcessing: `<svg ${attrs}><circle cx="8" cy="5.6" r="3.8"/><circle cx="5.6" cy="9.8" r="3.8"/><circle cx="10.4" cy="9.8" r="3.8"/></svg>`,
  mesh: `<svg ${attrs}><path d="M8 1.8 14 6l-2.3 7.5H4.3L2 6z"/><path d="M2 6l6 2.5L14 6M8 8.5 4.3 13.5M8 8.5l3.7 5M8 1.8v6.7"/></svg>`,
  clip: `<svg ${attrs}><circle cx="9.8" cy="2.9" r="1.2"/><path d="M4.5 6.5 7.8 5l2 1.4 2.2.8M7.8 5 7 9l2.5 2 .3 3.5M7 9l-1.2 2.3-3 .7"/></svg>`,
  animGraph: `<svg ${attrs}><rect x="1.8" y="2.5" width="5" height="3.5" rx="1"/><rect x="9.2" y="10" width="5" height="3.5" rx="1"/><path d="M6.8 4.2h4.9V10M11.7 10l-1.4-1.7M11.7 10l1.4-1.7"/></svg>`,
  image: `<svg ${attrs}><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1"/><circle cx="5.3" cy="6.2" r="1.1"/><path d="M2 12l3.8-3.4 2.2 2 3-3.1 3.1 3"/></svg>`,
  ui: `<svg ${attrs}><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1"/><path d="M1.8 6h12.4M4.5 8.5h4"/><rect x="8.5" y="10" width="3.5" height="1.5" fill="currentColor"/></svg>`,
  move: `<svg ${attrs}><path d="M8 1.5v13M1.5 8h13M8 1.5 6.2 3.3M8 1.5l1.8 1.8M8 14.5l-1.8-1.8M8 14.5l1.8-1.8M1.5 8l1.8-1.8M1.5 8l1.8 1.8M14.5 8l-1.8-1.8M14.5 8l-1.8 1.8"/></svg>`,
  rotate: `<svg ${attrs}><path d="M13.2 8A5.2 5.2 0 1 1 11.6 4.2"/><path d="M11.8 1.6v2.8H9"/></svg>`,
  scale: `<svg ${attrs}><rect x="2" y="7" width="7" height="7"/><path d="M9 7l5-5M10.5 2H14v3.5"/></svg>`,
  folder: `<svg ${attrs}><path d="M1.8 4.2h4.5l1.4 1.5h6.5v7.5H1.8z"/></svg>`,
  camera: `<svg ${attrs}><rect x="1.5" y="4.5" width="9" height="7.5" rx="1"/><path d="M10.5 7.5 14.5 5v6.5l-4-2.5"/></svg>`,
  light: `<svg ${attrs}><path d="M5.5 11.5V10A4.3 4.3 0 1 1 10.5 10v1.5z"/><path d="M6 13.5h4M7 15h2"/></svg>`,
  particles: `<svg ${attrs}><circle cx="7" cy="12" r="2.5"/><circle cx="12" cy="7" r="2"/><circle cx="3" cy="5" r="1.5"/><path d="M8 1v4M6 3h4"/></svg>`,
  sound: `<svg ${attrs}><path d="M2 6h2.5L8 3v10L4.5 10H2z"/><path d="M10.3 5.8a3.2 3.2 0 0 1 0 4.4M12 4a5.7 5.7 0 0 1 0 8"/></svg>`,
  soundOff: `<svg ${attrs}><path d="M2 6h2.5L8 3v10L4.5 10H2z"/><path d="M10.5 6l4 4M14.5 6l-4 4"/></svg>`,
  repeat: `<svg ${attrs}><path d="M3 6.5V5a1.5 1.5 0 0 1 1.5-1.5h7M11 1.8 13 3.5 11 5.2M13 9.5V11a1.5 1.5 0 0 1-1.5 1.5h-7M5 14.2 3 12.5 5 10.8"/></svg>`,
  stop: `<svg ${attrs}><path d="M3.5 3.5h9v9h-9z" fill="currentColor"/></svg>`,
  /** Runs one frame. */
  step: `<svg ${attrs}><path d="M3.5 3.2v9.6L10 8z" fill="currentColor"/><path d="M12.3 3.2v9.6" stroke-width="1.8"/></svg>`,
  /** A game inside of the window. {@link play} opens one of its own. */
  playInEditor: `<svg ${attrs}><rect x="1.8" y="2.3" width="12.4" height="11.4" rx="1.2"/><path d="M6.3 5.2v5.6L11 8z" fill="currentColor"/></svg>`,
  pause: `<svg ${attrs}><path d="M4 3h2.5v10H4zM9.5 3H12v10H9.5z" fill="currentColor"/></svg>`,
  audioListener: `<svg ${attrs}><path d="M2.5 10V8a5.5 5.5 0 0 1 11 0v2"/><rect x="2" y="9.5" width="3" height="4.5" rx="1"/><rect x="11" y="9.5" width="3" height="4.5" rx="1"/></svg>`,
  lock: `<svg ${attrs}><rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>`,
  link: `<svg ${attrs}><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7L8.3 4"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.1 9.2a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/></svg>`,
  caret: `<svg ${attrs}><path d="M6 4l4 4-4 4" /></svg>`,
  back: `<svg ${attrs}><path d="M13 8H3.5M7.5 4 3.5 8l4 4"/></svg>`,
  more: `<svg ${attrs}><circle cx="8" cy="3.5" r=".6"/><circle cx="8" cy="8" r=".6"/><circle cx="8" cy="12.5" r=".6"/></svg>`,
  globalSpace: `<svg ${attrs}><circle cx="8" cy="8" r="6"/><ellipse cx="8" cy="8" rx="2.6" ry="6"/><path d="M2 8h12"/></svg>`,
  localSpace: `<svg ${attrs}><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><path d="M8 8.2 13.5 5M8 8.2v6M8 8.2 2.5 5" stroke-dasharray="1.5 1.5"/></svg>`,
  normalSpace: `<svg ${attrs}><path d="M2 13.5 14 11"/><path d="M8 12.2V2.5M5.6 4.9 8 2.5l2.4 2.4"/></svg>`,
  viewSpace: `<svg ${attrs}><rect x="1.8" y="3" width="12.4" height="10" rx="1.6"/><path d="M8 5.6v4.8M5.6 8h4.8"/></svg>`,
  parentSpace: `<svg ${attrs}><rect x="2" y="1.8" width="5.4" height="4.2" rx="1"/><rect x="8.6" y="10" width="5.4" height="4.2" rx="1"/><path d="M4.7 6v6.1h3.9"/></svg>`,
  magnet: `<svg ${attrs}><path d="M3 2.5v5.7a5 5 0 0 0 10 0V2.5H9.8v5.7a1.8 1.8 0 0 1-3.6 0V2.5z"/><path d="M3 5.2h3.2M9.8 5.2H13"/></svg>`,
  snapIncrement: `<svg ${attrs}><path d="M1.8 12.5h12.4M3 12.5V8.8M6.3 12.5v-2M9.7 12.5v-2M13 12.5V8.8"/><path d="M3 5.2h9.5M10.5 3.2l2 2-2 2"/></svg>`,
  snapGrid: `<svg ${attrs}><path d="M2 5.5h12M2 10.5h12M5.5 2v12M10.5 2v12"/></svg>`,
  snapVertex: `<svg ${attrs}><path d="M4.5 13.5v-9h9" stroke-opacity=".55"/><rect x="2.3" y="2.3" width="4.4" height="4.4" fill="currentColor"/></svg>`,
  snapEdge: `<svg ${attrs}><path d="M4 3h9.5v10H4" stroke-opacity=".55"/><path d="M4 2.5v11" stroke-width="2.6"/></svg>`,
  snapFace: `<svg ${attrs}><rect x="2.8" y="2.8" width="10.4" height="10.4" fill="currentColor" fill-opacity=".45"/></svg>`,
  snapVolume: `<svg ${attrs}><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>`,
  snapEdgeCenter: `<svg ${attrs}><path d="M4 3h9.5v10H4" stroke-opacity=".55"/><path d="M4 2.5v11"/><circle cx="4" cy="8" r="2" fill="currentColor"/></svg>`,
  snapEdgePerpendicular: `<svg ${attrs}><path d="M2 13h12" stroke-width="2"/><path d="M8 13V2.5M8 9.5h3.5V13"/></svg>`,
  snapFaceCenter: `<svg ${attrs}><rect x="2.8" y="2.8" width="10.4" height="10.4"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>`,
  /** The ground grid of the scene view. {@link snapGrid} is for snapping. */
  groundGrid: `<svg ${attrs}><path d="M4.8 4h6.4l3.3 8.5h-13z"/><path d="M3.4 7.6h9.2M6.9 4 5.8 12.5M9.1 4l1.1 8.5"/></svg>`,
  caretDown: `<svg ${attrs}><path d="M4 6l4 4 4-4"/></svg>`,
  caretUp: `<svg ${attrs}><path d="M4 10l4-4 4 4"/></svg>`,
  play: `<svg ${attrs}><path d="M4.5 2.8v10.4L13 8z" fill="currentColor"/></svg>`,
  phone: `<svg ${attrs}><rect x="4" y="1.5" width="8" height="13" rx="1.5"/><path d="M7 12.3h2"/></svg>`,
  server: `<svg ${attrs}><rect x="2" y="2.5" width="12" height="4.7" rx="1"/><rect x="2" y="8.8" width="12" height="4.7" rx="1"/><path d="M4.6 4.85h.1M4.6 11.15h.1M8.5 4.85h3M8.5 11.15h3"/></svg>`,
  output: `<svg ${attrs}><rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1"/><path d="M4.5 6 6.8 8 4.5 10M8.3 10.3h3"/></svg>`,
  qrCode: `<svg ${attrs}><path d="M2.2 2.2h4v4h-4zM9.8 2.2h4v4h-4zM2.2 9.8h4v4h-4z"/><path d="M9.8 9.8h1.4v1.4M13.8 9.8v1.4M9.8 13.8h1.4M13.8 13.8h-.2"/></svg>`,
  plus: `<svg ${attrs}><path d="M8 3v10M3 8h10"/></svg>`,
  reveal: `<svg ${attrs}><path d="M7 3.5H2.8v9.7h9.7V9"/><path d="M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/></svg>`,
  target: `<svg ${attrs}><circle cx="8" cy="8" r="5.5"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/></svg>`,
  minus: `<svg ${attrs}><path d="M3 8h10"/></svg>`,
  close: `<svg ${attrs}><path d="M4 4l8 8M12 4l-8 8"/></svg>`,
  eye: `<svg ${attrs}><path d="M1.2 8S3.6 3.6 8 3.6 14.8 8 14.8 8 12.4 12.4 8 12.4 1.2 8 1.2 8z"/><circle cx="8" cy="8" r="2.1"/></svg>`,
  gizmos: `<svg ${attrs}><path d="M1 6.6S3.2 2.6 7.2 2.6 13.4 6.6 13.4 6.6 11.2 10.6 7.2 10.6 1 6.6 1 6.6z"/><circle cx="7.2" cy="6.6" r="1.7"/><path d="M9 8.4l5.4 2.4-2.4.8 1.5 2.6-1.2.7-1.5-2.6-1.8 1.8z" fill="currentColor"/></svg>`,
  wireframeMode: `<svg ${attrs}><circle cx="8" cy="8" r="6"/><ellipse cx="8" cy="8" rx="6" ry="2.2"/><ellipse cx="8" cy="8" rx="2.6" ry="6"/></svg>`,
  solidMode: `<svg ${attrs}><circle cx="8" cy="8" r="6" fill="currentColor"/></svg>`,
  materialMode: `<svg ${attrs}><circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/><path d="M4.8 6.4A3.6 3.6 0 0 1 7 4.4"/></svg>`,
  renderedMode: `<svg ${attrs}><circle cx="7" cy="6.2" r="4.2" fill="currentColor" fill-opacity=".35"/><path d="M4.6 5A2.8 2.8 0 0 1 6.3 3.6"/><path d="M3 12.2c1.2.9 3 1.4 5.2 1.4 3 0 5.2-.9 5.2-1.9 0-.6-.7-1.1-1.8-1.4" fill="currentColor" fill-opacity=".5"/></svg>`,
  eyeOff: `<svg ${attrs}><path d="M1.2 8S3.6 3.6 8 3.6 14.8 8 14.8 8 12.4 12.4 8 12.4 1.2 8 1.2 8z"/><circle cx="8" cy="8" r="2.1"/><path d="M2.5 13.5 13.5 2.5"/></svg>`,
  script: `<svg ${attrs}><path d="M3 1.8h6.5L13 5.3v8.9H3z"/><path d="M9.5 1.8v3.5H13M6.6 8 5 9.6l1.6 1.6M9.4 8 11 9.6l-1.6 1.6"/></svg>`,
  pencil: `<svg ${attrs}><path d="M2.5 13.5l.7-3L10.8 2.9a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2L5.5 12.8zM9.5 4.2l2.3 2.3"/></svg>`,
  filePlus: `<svg ${attrs}><path d="M3.5 1.8h6L13 5.3v8.9H3.5z"/><path d="M9.5 1.8v3.5H13M8.2 7.5v4M6.2 9.5h4"/></svg>`,
  search: `<svg ${attrs}><circle cx="7" cy="7" r="4.5"/><path d="M10.3 10.3 14 14"/></svg>`,
  bot: `<svg ${attrs}><rect x="2.5" y="5" width="11" height="8.5" rx="2"/><path d="M8 5V2.5M5.8 8.5v1M10.2 8.5v1"/></svg>`,
  checklist: `<svg ${attrs}><path d="M2 4l1.2 1.2L5.4 3M2 11l1.2 1.2L5.4 10M8 4.2h6M8 11.2h6"/></svg>`,
  question: `<svg ${attrs}><circle cx="8" cy="8" r="6.2"/><path d="M6.2 6.2a1.9 1.9 0 1 1 2.6 1.8c-.6.25-.8.6-.8 1.3M8 11.4v.1"/></svg>`,
  book: `<svg ${attrs}><path d="M8 3.8C6.5 2.7 4.5 2.5 2 2.8v10c2.5-.3 4.5-.1 6 1 1.5-1.1 3.5-1.3 6-1v-10c-2.5-.3-4.5-.1-6 1zM8 3.8v10"/></svg>`,
  puzzle: `<svg ${attrs}><path d="M3 4.5h3a1.7 1.7 0 1 1 3.4 0h3.1v3a1.7 1.7 0 1 1 0 3.4v3.1H3z"/></svg>`,
  copy: `<svg ${attrs}><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.2"/><path d="M10.5 5.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h2.5"/></svg>`,
  display: `<svg ${attrs}><rect x="1.8" y="2.8" width="12.4" height="8.2" rx="1"/><path d="M5.5 13.5h5M8 11v2.5"/></svg>`,
  gravity: `<svg ${attrs}><circle cx="8" cy="4.6" r="2.8"/><path d="M2 13.8h12M8 9v3M6.6 10.7 8 12l1.4-1.3"/></svg>`,
  layers: `<svg ${attrs}><path d="M8 2.2 14 5.5 8 8.8 2 5.5z"/><path d="M2 8.6 8 12l6-3.4"/></svg>`,
  tag: `<svg ${attrs}><path d="M2.2 2.2h5.3l6.3 6.3-5.3 5.3-6.3-6.3z"/><circle cx="5.3" cy="5.3" r=".9"/></svg>`,
  trash: `<svg ${attrs}><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.5 6.5v4.5M9.5 6.5v4.5"/></svg>`,
  save: `<svg ${attrs}><path d="M2.5 2.5h9l2 2v9h-11z"/><path d="M5 2.5V6h5V2.5M4.5 13.5v-4h7v4"/></svg>`,
  sliders: `<svg ${attrs}><path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7"/><circle cx="10.5" cy="4.5" r="1.5"/><circle cx="5.5" cy="11.5" r="1.5"/></svg>`,
  plug: `<svg ${attrs}><path d="M5.5 1.8V5M10.5 1.8V5M3.8 5h8.4v2.5a4.2 4.2 0 0 1-8.4 0zM8 11.7v2.5"/></svg>`,
  check: `<svg ${attrs}><path d="M3 8.5 6.5 12 13 4.5"/></svg>`,
  spinner: `<svg ${attrs}><path d="M8 2a6 6 0 1 1-6 6"/></svg>`,
  info: `<svg ${attrs}><circle cx="8" cy="8" r="6.2"/><path d="M8 7.3v4M8 4.8v.1"/></svg>`,
  history: `<svg ${attrs}><path d="M2.6 6.4A5.8 5.8 0 1 1 2.2 9"/><path d="M2.4 2.8v3.6H6M8 4.9v3.3l2.3 1.4"/></svg>`,
  warning: `<svg ${attrs}><path d="M8 2.2 14.5 13.5h-13z"/><path d="M8 6.5v3M8 11.5v.1"/></svg>`,
  circle: `<svg ${attrs}><circle cx="8" cy="8" r="5.5"/></svg>`,
  diamond: `<svg ${attrs}><path d="M8 1.8 14.2 8 8 14.2 1.8 8z" fill="currentColor" fill-opacity=".35"/></svg>`,
  star: `<svg ${attrs}><path d="M8 1.8 9.9 5.8 14.3 6.4 11.1 9.4 11.9 13.8 8 11.7 4.1 13.8 4.9 9.4 1.7 6.4 6.1 5.8z" fill="currentColor" fill-opacity=".35"/></svg>`,
  heart: `<svg ${attrs}><path d="M8 13.8 2.9 8.6a3.3 3.3 0 0 1 0-4.7 3.3 3.3 0 0 1 4.7 0L8 4.3l.4-.4a3.3 3.3 0 0 1 4.7 0 3.3 3.3 0 0 1 0 4.7z" fill="currentColor" fill-opacity=".35"/></svg>`,
  flag: `<svg ${attrs}><path d="M4 14.5v-13"/><path d="M4 2.3h8.8L10.6 5.4l2.2 3.1H4z" fill="currentColor" fill-opacity=".35"/></svg>`,
  pin: `<svg ${attrs}><path d="M8 14.5S3.3 9.8 3.3 6.3a4.7 4.7 0 0 1 9.4 0C12.7 9.8 8 14.5 8 14.5z" fill="currentColor" fill-opacity=".35"/><circle cx="8" cy="6.3" r="1.5"/></svg>`,
  person: `<svg ${attrs}><circle cx="8" cy="4.6" r="2.8" fill="currentColor" fill-opacity=".35"/><path d="M2.8 14c0-3 2.2-4.8 5.2-4.8s5.2 1.8 5.2 4.8z" fill="currentColor" fill-opacity=".35"/></svg>`,
  door: `<svg ${attrs}><path d="M3.8 14V2h8.4v12M2 14h12"/><path d="M9.8 8v.6"/></svg>`,
  key: `<svg ${attrs}><circle cx="5" cy="10.8" r="3"/><path d="M7.2 8.6l6-6M10.6 5.2l2 2M12.6 3.2l1.2 1.2"/></svg>`,
  sparkle: `<svg ${attrs}><path d="M7 2.5c.5 3.2 1.8 4.5 5 5-3.2.5-4.5 1.8-5 5-.5-3.2-1.8-4.5-5-5 3.2-.5 4.5-1.8 5-5z"/><path d="M12.5 1.5v3M11 3h3M12.8 11.5v2.6M11.5 12.8h2.6"/></svg>`,
  claude: `<svg ${attrs}><path d="M8 1.8v12.4M1.8 8h12.4M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8" stroke-width="1.7"/></svg>`,
  chatgpt: `<svg ${attrs}><rect x="5.7" y="1.6" width="4.6" height="12.8" rx="2.3"/><rect x="5.7" y="1.6" width="4.6" height="12.8" rx="2.3" transform="rotate(60 8 8)"/><rect x="5.7" y="1.6" width="4.6" height="12.8" rx="2.3" transform="rotate(120 8 8)"/></svg>`,
  chat: `<svg ${attrs}><path d="M2 3h12v8.5H7.5L4 14v-2.5H2z"/></svg>`,
  send: `<svg ${attrs}><path d="M14 2 1.8 6.8l4.9 2.5 2.5 4.9zM6.7 9.3 14 2"/></svg>`,
  shield: `<svg ${attrs}><path d="M8 1.8 13.2 3.8v3.9c0 3.2-2.2 5.4-5.2 6.5-3-1.1-5.2-3.3-5.2-6.5V3.8z"/></svg>`,
  gauge: `<svg ${attrs}><path d="M2.2 12a6.3 6.3 0 1 1 11.6 0M8 9.5l3-3.2"/><circle cx="8" cy="9.8" r=".8"/></svg>`,
} as const;

const meshMarkup: Record<string, string> = {
  box: `<svg ${attrs}><path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6"/></svg>`,
  sphere: `<svg ${attrs}><circle cx="8" cy="8" r="6"/><ellipse cx="8" cy="8" rx="6" ry="2.2"/></svg>`,
  capsule: `<svg ${attrs}><rect x="4.5" y="1.5" width="7" height="13" rx="3.5"/></svg>`,
  cylinder: `<svg ${attrs}><ellipse cx="8" cy="3.5" rx="5" ry="1.8"/><path d="M3 3.5v9c0 1 2.2 1.8 5 1.8s5-.8 5-1.8v-9"/></svg>`,
  cone: `<svg ${attrs}><path d="M8 1.5 3 12.5M8 1.5l5 11"/><ellipse cx="8" cy="12.5" rx="5" ry="1.8"/></svg>`,
  plane: `<svg ${attrs}><path d="M1.5 10 6 5.5h8.5L10 10z"/></svg>`,
  torus: `<svg ${attrs}><ellipse cx="8" cy="8" rx="6.5" ry="4"/><ellipse cx="8" cy="7.6" rx="2.6" ry="1.3"/></svg>`,
};

export type IconName = keyof typeof markup;

/** The icons that were used before. Copying one is a lot faster than reading its markup again. */
const originals = new Map<IconName, SVGSVGElement>();

export function icon(name: IconName): SVGSVGElement {
  let original = originals.get(name);
  if (!original) {
    original = svg(markup[name]);
    originals.set(name, original);
  }
  return document.importNode(original, true);
}

/** The picture of a scene icon. A label shows a tag where there is no name to show. */
export function sceneIconName(icon: SceneIconName): IconName {
  return icon === 'label' ? 'tag' : icon;
}

/** A square of a color, or an empty one for none. A check mark shows the current one. */
export function swatchIcon(color: string | null, isCurrent: boolean): SVGSVGElement {
  const fill = color ? `fill="${color}" stroke="none"` : '';
  const check = isCurrent
    ? `<path d="M5 8.2 7.2 10.4 11 5.8" stroke-width="1.8"${color ? ' stroke="#17181b"' : ''}/>`
    : '';
  return svg(
    `<svg ${attrs}><rect x="1.5" y="1.5" width="13" height="13" rx="3" ${fill}/>${check}</svg>`,
  );
}

export function meshIcon(primitive: string): SVGSVGElement {
  return svg(meshMarkup[primitive] ?? markup.gameObject);
}
