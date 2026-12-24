const { spawn } = require('child_process');

// Persistent low-latency Win32 foreground window saver/restorer.
// Keeps one hidden PowerShell worker alive so SAVE/RESTORE completes in ~1-3ms
// without touching the mouse cursor or stealing clicks.
const PS_HELPER = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class AuroraFocusWin32 {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    public static long GetFg() {
        return GetForegroundWindow().ToInt64();
    }

    public static bool Restore(long rawHwnd) {
        if (rawHwnd == 0) return false;
        IntPtr target = new IntPtr(rawHwnd);
        if (!IsWindow(target) || IsIconic(target)) return false;

        IntPtr currentFg = GetForegroundWindow();
        if (currentFg == target) return true;

        uint pid1, pid2;
        uint fgTid = currentFg != IntPtr.Zero ? GetWindowThreadProcessId(currentFg, out pid1) : 0;
        uint targetTid = GetWindowThreadProcessId(target, out pid2);
        uint myTid = GetCurrentThreadId();

        bool attFg = false;
        bool attTarget = false;
        try {
            if (fgTid != 0 && fgTid != myTid) attFg = AttachThreadInput(myTid, fgTid, true);
            if (targetTid != 0 && targetTid != myTid) attTarget = AttachThreadInput(myTid, targetTid, true);
            BringWindowToTop(target);
            return SetForegroundWindow(target);
        } finally {
            if (attTarget) AttachThreadInput(myTid, targetTid, false);
            if (attFg) AttachThreadInput(myTid, fgTid, false);
        }
    }
}
"@
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

$savedHwnd = [long]0
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $cmd = $line.Trim()
    if ($cmd -eq 'SAVE') {
        $savedHwnd = [AuroraFocusWin32]::GetFg()
        [Console]::Out.WriteLine("OK:$savedHwnd")
        [Console]::Out.Flush()
    } elseif ($cmd -eq 'RESTORE') {
        $ok = $false
        if ($savedHwnd -ne 0) {
            $ok = [AuroraFocusWin32]::Restore($savedHwnd)
        }
        [Console]::Out.WriteLine("OK:$ok")
        [Console]::Out.Flush()
    } elseif ($cmd -eq 'CLEAR') {
        $savedHwnd = [long]0
        [Console]::Out.WriteLine("OK")
        [Console]::Out.Flush()
    } elseif ($cmd -eq 'QUIT') {
        break
    }
}
`;

class FocusHelper {
  constructor() {
    this.proc = null;
    this.ready = false;
    this.buffer = '';
    this.pending = [];
    this.start();
  }

  start() {
    if (process.platform !== 'win32') return;
    try {
      const encoded = Buffer.from(PS_HELPER, 'utf16le').toString('base64');
      this.proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }
      );

      this.proc.stdout.on('data', (chunk) => {
        this.buffer += chunk.toString('utf8');
        let idx;
        while ((idx = this.buffer.indexOf('\n')) !== -1) {
          const line = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (line === 'READY') {
            this.ready = true;
            continue;
          }
          const next = this.pending.shift();
          if (next) next.resolve(line);
        }
      });

      this.proc.on('exit', () => {
        this.ready = false;
        this.proc = null;
        while (this.pending.length) {
          this.pending.shift().resolve('');
        }
      });
    } catch {
      this.proc = null;
    }
  }

  send(cmd, timeoutMs = 150) {
    if (!this.proc || !this.ready || !this.proc.stdin.writable) {
      return Promise.resolve('');
    }
    return new Promise((resolve) => {
      const entry = { resolve };
      const timer = setTimeout(() => {
        const pos = this.pending.indexOf(entry);
        if (pos >= 0) this.pending.splice(pos, 1);
        resolve('');
      }, timeoutMs);

      entry.resolve = (val) => {
        clearTimeout(timer);
        resolve(val);
      };

      this.pending.push(entry);
      try {
        this.proc.stdin.write(`${cmd}\n`);
      } catch {
        const pos = this.pending.indexOf(entry);
        if (pos >= 0) this.pending.splice(pos, 1);
        clearTimeout(timer);
        resolve('');
      }
    });
  }

  async saveForeground() {
    return await this.send('SAVE', 120);
  }

  async restoreForeground() {
    return await this.send('RESTORE', 180);
  }

  async clearSaved() {
    return await this.send('CLEAR', 80);
  }

  dispose() {
    if (!this.proc) return;
    try {
      this.proc.stdin.write('QUIT\n');
    } catch { /* ignore */ }
    try {
      this.proc.kill();
    } catch { /* ignore */ }
    this.proc = null;
  }
}

module.exports = { FocusHelper };
