/**
 * Brings the window of the code editor to the front on Windows. An editor that is already open gets
 * the file from the command that was started, but Windows does not let it take the focus from
 * Easel. A process that the program in front has started may, so Easel starts a PowerShell that
 * finds the window of the editor and gives it the focus. Other systems are left to the editor.
 */

import { spawn } from 'node:child_process';
import { win32 } from 'node:path';

/** How long the editor has to show a window of the project, before any window of it will do. */
const WINDOW_WAIT_MS = 8000;

/** The process of a command, where its name is not the name of the command. */
const PROCESS_NAMES: Readonly<Record<string, readonly string[]>> = {
  'code-insiders': ['Code - Insiders'],
  codium: ['VSCodium'],
  subl: ['sublime_text'],
  webstorm: ['webstorm64', 'webstorm'],
};

/** The names, without `.exe`, of the processes that can have the window of an editor. */
export function editorProcessNames(command: string): string[] {
  const name = win32.basename(command).replace(/\.(exe|cmd|bat|com)$/i, '');
  const key = name.toLowerCase();
  return Object.hasOwn(PROCESS_NAMES, key) ? [...PROCESS_NAMES[key]!] : [name];
}

/**
 * Waits for a window of the editor that has the name of the project in its title, or else takes
 * the one used last. Does nothing once the user has gone on to another program. It reads what to
 * look for from the environment, so no path or name becomes part of the script.
 */
export const FOCUS_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class EaselWindows {
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int show);
  [DllImport("user32.dll")]
  public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

  // From the front to the back.
  public static IntPtr[] Visible() {
    var windows = new List<IntPtr>();
    EnumWindows((window, data) => {
      if (IsWindowVisible(window)) windows.Add(window);
      return true;
    }, IntPtr.Zero);
    return windows.ToArray();
  }

  public static string Title(IntPtr window) {
    var text = new StringBuilder(1024);
    GetWindowText(window, text, text.Capacity);
    return text.ToString();
  }

  public static int Owner(IntPtr window) {
    uint id;
    GetWindowThreadProcessId(window, out id);
    return (int)id;
  }
}
'@

# A name in a title stands alone between dashes or parentheses, as in "a.js - Game - Editor".
function Test-Title($title, $name) {
  if (-not $name) { return $false }
  $start = '(^|[-\\u2013\\u2014] |\\(|\\u25cf )'
  $end = '($| [-\\u2013\\u2014]|\\)| \\[| \\()'
  return $title -match ($start + [regex]::Escape($name) + $end)
}

$names = $env:EASEL_EDITOR_PROCESSES -split '\\|'
$deadline = (Get-Date).AddMilliseconds([int]$env:EASEL_EDITOR_WAIT_MS)
while ($true) {
  $ids = @(Get-Process -Name $names -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  $best = $null
  $bestScore = -1
  foreach ($window in [EaselWindows]::Visible()) {
    if ($ids -notcontains [EaselWindows]::Owner($window)) { continue }
    $title = [EaselWindows]::Title($window)
    if (-not $title) { continue }
    $score = 0
    if (Test-Title $title $env:EASEL_EDITOR_FOLDER) { $score += 2 }
    if (Test-Title $title $env:EASEL_EDITOR_FILE) { $score += 1 }
    if ($score -gt $bestScore) {
      $best = $window
      $bestScore = $score
    }
  }
  if ($bestScore -ge 2 -or (Get-Date) -ge $deadline) { break }
  Start-Sleep -Milliseconds 200
}
if ($null -eq $best) { exit }

$front = [EaselWindows]::Owner([EaselWindows]::GetForegroundWindow())
if ($front -ne 0 -and $front -ne [int]$env:EASEL_PID -and $ids -notcontains $front) { exit }

if ([EaselWindows]::IsIconic($best)) { [void][EaselWindows]::ShowWindowAsync($best, 9) }
if (-not [EaselWindows]::SetForegroundWindow($best)) {
  # Whoever sent the last input may set the window in front. A key of no kind does nothing else.
  [EaselWindows]::keybd_event(0, 0, 2, [UIntPtr]::Zero)
  [void][EaselWindows]::SetForegroundWindow($best)
}
`;

/** What {@link FOCUS_SCRIPT} reads from its environment. */
export function focusEnvironment(
  command: string,
  project: string,
  file?: string,
): Record<string, string> {
  return {
    EASEL_PID: String(process.pid),
    EASEL_EDITOR_PROCESSES: editorProcessNames(command).join('|'),
    EASEL_EDITOR_FOLDER: win32.basename(project),
    EASEL_EDITOR_FILE: file === undefined ? '' : win32.basename(file),
    EASEL_EDITOR_WAIT_MS: String(WINDOW_WAIT_MS),
  };
}

/**
 * Brings the editor that was started with `command` to the front, if the system is Windows. Call it
 * while Easel is in front. It goes on by itself, and a failure only leaves the window where it is.
 * @returns Stops it, for an editor that turned out not to start.
 */
export function focusCodeEditor(command: string, project: string, file?: string): () => void {
  if (process.platform !== 'win32') return () => {};
  const powershell = win32.join(
    process.env['SystemRoot'] ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', FOCUS_SCRIPT], {
    env: { ...process.env, ...focusEnvironment(command, project, file) },
    stdio: 'ignore',
    windowsHide: true,
    timeout: WINDOW_WAIT_MS * 3,
  });
  child.on('error', () => {});
  child.unref();
  return () => void child.kill();
}
