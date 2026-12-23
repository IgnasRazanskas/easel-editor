/** The multiplayer server of a project, as the buttons next to Play show it. */
export interface GameServerState {
  /** Whether the project has one, in `server/`. */
  exists: boolean;
  /** While it is `starting`, Rust builds it. That takes minutes the first time. */
  status: 'stopped' | 'starting' | 'running';
  /** Where games connect to, while it is running. */
  port: number | null;
  /** Why it ended by itself. Null if it did not. */
  problem: string | null;
  /** The end of what Rust and the server printed since it was started last. */
  output: string;
}
