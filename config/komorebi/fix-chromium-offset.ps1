# Resets any displaced Chromium/Electron "Intermediate D3D Window" child HWND
# back to (0, 0) in its parent's client coordinates (Chromium issue 580293057).
$ErrorActionPreference = 'Stop'

if (-not ('Winix.ChromiumOffsetFix' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

namespace Winix {
  public static class ChromiumOffsetFix {
    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X, Y; }

    private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOZORDER = 0x0004;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_NOOWNERZORDER = 0x0200;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr hWndParent, EnumProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern IntPtr GetParent(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(
      IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags
    );

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    public static int Run() {
      SetProcessDpiAwarenessContext(new IntPtr(-4)); // PER_MONITOR_AWARE_V2
      int fixedCount = 0;

      EnumWindows((top, _) => {
        EnumChildWindows(top, (child, __) => {
          var className = new StringBuilder(64);
          if (GetClassName(child, className, className.Capacity) == 0) {
            return true;
          }
          if (className.ToString() != "Intermediate D3D Window") {
            return true;
          }

          IntPtr parent = GetParent(child);
          if (parent == IntPtr.Zero) {
            return true;
          }

          RECT childRect;
          POINT clientOrigin = new POINT();
          if (!GetWindowRect(child, out childRect) || !ClientToScreen(parent, ref clientOrigin)) {
            return true;
          }

          if (childRect.Left != clientOrigin.X || childRect.Top != clientOrigin.Y) {
            SetWindowPos(
              child,
              IntPtr.Zero,
              0,
              0,
              0,
              0,
              SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER
            );
            fixedCount++;
          }
          return true;
        }, IntPtr.Zero);
        return true;
      }, IntPtr.Zero);

      return fixedCount;
    }
  }
}
'@
}

$null = [Winix.ChromiumOffsetFix]::Run()
