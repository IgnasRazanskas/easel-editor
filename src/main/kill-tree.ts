import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Ends a program right away. On Windows that would leave what it started running, so this too.
 * @param groupSignal For a program that was started with `detached`: ends what it started elsewhere
 *   too, with this signal. They can ignore `SIGTERM`.
 */
export function killTree(child: ChildProcess, groupSignal?: NodeJS.Signals): void {
  const { pid } = child;
  if (pid === undefined) return;
  if (process.platform === 'win32') {
    const args = ['/pid', String(pid), '/T', '/F'];
    const killer = spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' });
    killer.on('error', () => child.kill());
  } else if (groupSignal) {
    try {
      process.kill(-pid, groupSignal);
    } catch {
      child.kill(groupSignal); // it ended meanwhile
    }
  } else child.kill();
}
