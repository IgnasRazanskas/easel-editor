import { protocol } from 'electron';
import { ASSET_SCHEME, editorRequestOf, packageImageOf } from '../shared/asset-url';
import { readAsset, readEditorFile, readPackageImage } from './projects/read-asset';
import type { ProjectSession } from './projects/session';

/** Lets pages load addresses of assets like those of the web. Call it before the app is ready. */
export function registerAssetScheme(): void {
  const privileges = {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true, // audio players
  };
  protocol.registerSchemesAsPrivileged([{ scheme: ASSET_SCHEME, privileges }]);
}

export function serveAssets(getSession: () => ProjectSession | null): void {
  protocol.handle(ASSET_SCHEME, (request) => {
    const session = getSession();
    const shown = packageImageOf(request.url);
    if (shown && session) return readPackageImage(session.project.path, shown.name, shown.image);
    const wanted = editorRequestOf(request.url);
    if (wanted) return readEditorFile(wanted, session?.packages ?? []);
    const folder = session?.publicFolder ?? null;
    const range = request.headers.get('Range');
    return readAsset(request.url, folder, session?.packageFiles, range);
  });
}
