import { protocol } from 'electron';
import { ASSET_SCHEME, packageOfThumbnail } from '../shared/asset-url';
import { readAsset, readThumbnail } from './projects/read-asset';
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
    const name = packageOfThumbnail(request.url);
    if (name !== null) return readThumbnail(name);
    const session = getSession();
    const folder = session?.publicFolder ?? null;
    const range = request.headers.get('Range');
    return readAsset(request.url, folder, session?.packageFiles, range);
  });
}
