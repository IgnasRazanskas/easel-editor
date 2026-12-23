import { spawn, type ChildProcess } from 'node:child_process';

/** Ends a program right away. On Windows that would leave what it started running, so this too. */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    const args = ['/pid', String(child.pid), '/T', '/F'];
    const killer = spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' });
    killer.on('error', () => child.kill());
  } else child.kill();
}
