declare module 'virtual:easel-prefab-bundle' {
  const source: string;
  export default source;
}
declare module 'virtual:easel-prefab-sync' {
  export function packageDocuments(
    files: { path: string; contents: string }[],
  ): Map<string, string>;
}
