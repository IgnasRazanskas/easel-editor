// Build one PlayCanvas translation resource for Vue and text Elements.
const files = import.meta.glob('./locales/*.json', { eager: true, import: 'default' });
const fallback = files['./locales/en-US.json'];

export default {
  header: { version: 1 },
  data: Object.entries(files).map(([path, messages]) => ({
    info: { locale: path.slice('./locales/'.length, path.lastIndexOf('.')) },
    messages: { ...fallback, ...messages },
  })),
};
