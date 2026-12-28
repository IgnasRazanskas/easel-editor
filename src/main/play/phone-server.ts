import { networkInterfaces } from 'node:os';
import { PlayServer, type Game, type ServedGame } from './play-server';

/** Adapters of virtual machines, containers and VPNs, which a phone usually cannot reach. */
const VIRTUAL_ADAPTER =
  /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|tailscale|zerotier|vpn|^(br-|veth|virbr|bridge|utun|tun|tap)/i;

/**
 * Serves one game of a project to phones on the same network. It runs in the main process, so it
 * can never outlive Easel.
 */
export class PhoneServer {
  private readonly server: PlayServer;
  private game: ServedGame | null = null;
  /** The last thing that was asked for. Starting and stopping happen one after the other. */
  private last: Promise<unknown> = Promise.resolve();

  /**
   * @param addresses Finds the IPv4 addresses of this computer, the most likely one first.
   * @param readUnsaved Like that of {@link PlayServer}.
   */
  constructor(
    project: string,
    cacheFolder: string,
    private readonly addresses = (): string[] => networkAddresses(networkInterfaces()),
    readUnsaved?: (path: string) => string | undefined,
  ) {
    this.server = new PlayServer(project, cacheFolder, true, undefined, readUnsaved);
  }

  /**
   * Starts the server, or gives the one that runs a new game to serve from now on.
   * @returns Where a phone finds the game, for each address of this computer.
   */
  start(readGame: () => Promise<Game>): Promise<string[]> {
    return this.enqueue(async () => {
      const addresses = this.addresses();
      if (addresses.length === 0) {
        throw new Error('This computer is not connected to a network that a phone can join.');
      }
      const game = await this.server.add(await readGame());
      this.game?.remove();
      this.game = game;
      return addresses.map((address) => {
        const url = new URL('/', game.url);
        url.hostname = address;
        return url.href;
      });
    });
  }

  stop(): Promise<void> {
    return this.enqueue(async () => {
      this.game = null;
      await this.server.close();
    });
  }

  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = this.last.then(action);
    this.last = result.catch(() => undefined);
    return result;
  }
}

/** The IPv4 addresses that other devices may reach, those of a home or office network first. */
export function networkAddresses(interfaces: ReturnType<typeof networkInterfaces>): string[] {
  return Object.entries(interfaces)
    .flatMap(([name, infos = []]) =>
      infos
        .filter(({ family, internal }) => family === 'IPv4' && !internal)
        // An adapter gives itself such an address when it is not connected.
        .filter(({ address }) => !address.startsWith('169.254.'))
        .map(({ address }) => ({ address, rank: rankOf(name, address) })),
    )
    .sort((a, b) => a.rank - b.rank)
    .map(({ address }) => address);
}

function rankOf(adapter: string, address: string): number {
  const ranges = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];
  const range = ranges.findIndex((pattern) => pattern.test(address));
  return (range < 0 ? ranges.length : range) + (VIRTUAL_ADAPTER.test(adapter) ? 10 : 0);
}
