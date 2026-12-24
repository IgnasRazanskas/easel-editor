declare module 'virtual:easel-prefab-bundle' {
  const source: string;
  export default source;
}
// What src/renderer/src/core/prefabs/package-files.ts has.
declare module 'virtual:easel-prefab-sync' {
  interface SourceFile {
    path: string;
    contents: string;
  }
  interface ComponentType {
    type: string;
    property: string;
    fields: object[];
  }
  export function packageDocuments(
    files: SourceFile[],
    types?: ComponentType[],
  ): Map<string, string>;
  export function readComponentTypes(
    name: string,
    files: SourceFile[],
  ): { types: ComponentType[]; problems: string[] };
}
