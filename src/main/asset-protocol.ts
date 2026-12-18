import { protocol } from 'electron';
import { ASSET_SCHEME } from '../shared/asset-url';
import { readAsset } from './projects/read-asset';

/** Lets pages load addresses of assets like those of the web. Call it before the app is ready. */
export function registerAssetScheme(): void {
  const privileges = { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true };
  protocol.registerSchemesAsPrivileged([{ scheme: ASSET_SCHEME, privileges }]);
}

/** @param getFolder The `public` folder of the open project, or null if none is open. */
export function serveAssets(getFolder: () => string | null): void {
  protocol.handle(ASSET_SCHEME, (request) => readAsset(request.url, getFolder()));
}
