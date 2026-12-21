import { protocol } from 'electron';
import { ASSET_SCHEME } from '../shared/asset-url';
import { readAsset } from './projects/read-asset';
import type { ProjectSession } from './projects/session';

/** Lets pages load addresses of assets like those of the web. Call it before the app is ready. */
export function registerAssetScheme(): void {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true };
  protocol.registerSchemesAsPrivileged([{ scheme: ASSET_SCHEME, privileges }]);
}

export function serveAssets(getSession: () => ProjectSession | null): void {
  protocol.handle(ASSET_SCHEME, (request) => {
    const session = getSession();
    return readAsset(request.url, session?.publicFolder ?? null, session?.packageFiles);
  });
}
