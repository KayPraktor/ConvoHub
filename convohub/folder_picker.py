"""The system's own "choose a folder" dialog, so nobody has to copy and paste folder paths (DECISIONS #94).

In ConvoHub's own window it is pywebview's dialog (the modern Windows one). In the browser it is opened by the
server, which runs on the same computer: on Windows through PowerShell's FolderBrowserDialog, on the Mac through
AppleScript's "choose folder". Elsewhere there is none, and the user types the path as before.
"""

from __future__ import annotations

import subprocess
import sys
import threading
from pathlib import Path

_lock = threading.Lock()  # one dialog at a time
TIMEOUT_S = 15 * 60


class Busy(RuntimeError):
    pass


def supported() -> bool:
    from . import window
    return window.active() or sys.platform in ("win32", "darwin")


def pick(title: str = "", start: str = "") -> str | None:
    """Show the dialog and wait. The chosen folder, or None if the user cancelled (or there is no dialog)."""
    if not _lock.acquire(blocking=False):
        raise Busy("A folder dialog is already open.")
    try:
        start = str(Path(start)) if start and Path(start).is_dir() else str(Path.home())  # in the system's style
        from . import window
        if window.active() and not window.hidden():  # hidden: the user is in the browser (tray > browser)
            return window.pick_folder(start)
        if sys.platform == "win32":
            return _windows(title, start)
        if sys.platform == "darwin":
            return _mac(title, start)
        return None
    finally:
        _lock.release()


def _clean(out: bytes) -> str | None:
    path = out.decode("utf-8", errors="replace").strip()
    return str(Path(path)) if path and Path(path).is_dir() else None


# The modern Explorer-style folder dialog, the way pywebview opens it in the window: .NET Framework's
# FolderBrowserDialog is the old tree one, so an OpenFileDialog is switched to "pick folders" through its internal
# Vista dialog. If that internal API isn't there, the old dialog is the fallback.
# The values reach the script through environment variables, never through its text.
_PS = r"""
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{TopMost = $true; ShowInTaskbar = $false; Opacity = 0; StartPosition = 'CenterScreen'}
$owner.Show(); $owner.Activate()
try {
  $flags = [Reflection.BindingFlags]'Instance,Public,NonPublic'
  $asm = [System.Windows.Forms.Form].Assembly
  $tDialog = $asm.GetType('System.Windows.Forms.FileDialogNative+IFileDialog')
  $ofd = New-Object System.Windows.Forms.OpenFileDialog
  $ofd.InitialDirectory = $env:CONVOHUB_PICK_START
  $ofd.Title = $env:CONVOHUB_PICK_TITLE
  $ofd.Filter = "Folders|`n"
  $ofd.AddExtension = $false; $ofd.CheckFileExists = $false; $ofd.DereferenceLinks = $true; $ofd.RestoreDirectory = $true
  $dlg = [System.Windows.Forms.OpenFileDialog].GetMethod('CreateVistaDialog', $flags).Invoke($ofd, $null)
  [System.Windows.Forms.OpenFileDialog].GetMethod('OnBeforeVistaDialog', $flags).Invoke($ofd, @($dlg)) | Out-Null
  $opts = [System.Windows.Forms.FileDialog].GetMethod('GetOptions', $flags).Invoke($ofd, $null)
  $pick = $asm.GetType('System.Windows.Forms.FileDialogNative+FOS').GetField('FOS_PICKFOLDERS').GetValue($null)
  $tDialog.GetMethod('SetOptions', $flags).Invoke($dlg, @(($opts -bor $pick))) | Out-Null
  $events = $asm.GetType('System.Windows.Forms.FileDialog+VistaDialogEvents').GetConstructor($flags, $null, @([System.Windows.Forms.FileDialog]), $null).Invoke([object[]]@($ofd.PSObject.BaseObject))
  $adv = [object[]]@($events, [uint32]0)
  $tDialog.GetMethod('Advise').Invoke($dlg, $adv) | Out-Null
  try { $hr = $tDialog.GetMethod('Show').Invoke($dlg, @($owner.Handle)) }
  finally { $tDialog.GetMethod('Unadvise').Invoke($dlg, @($adv[1])) | Out-Null }
  if ($hr -eq 0) { Write-Output $ofd.FileName }
} catch {
  [Console]::Error.WriteLine("modern folder dialog failed: $_")
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = $env:CONVOHUB_PICK_TITLE
  $d.SelectedPath = $env:CONVOHUB_PICK_START
  if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }
}
$owner.Close()
"""


def _windows(title: str, start: str) -> str | None:
    import os
    env = dict(os.environ, CONVOHUB_PICK_TITLE=title or "ConvoHub", CONVOHUB_PICK_START=start)
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-STA", "-Command", _PS],
                           capture_output=True, env=env, timeout=TIMEOUT_S, stdin=subprocess.DEVNULL,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.TimeoutExpired):
        return None
    return _clean(r.stdout)


_AS = """on run argv
  set p to choose folder with prompt (item 1 of argv) default location (POSIX file (item 2 of argv))
  return POSIX path of p
end run"""


def _mac(title: str, start: str) -> str | None:
    try:
        r = subprocess.run(["osascript", "-e", _AS, title or "ConvoHub", start], capture_output=True,
                           timeout=TIMEOUT_S, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return _clean(r.stdout) if r.returncode == 0 else None  # 1: the user cancelled
