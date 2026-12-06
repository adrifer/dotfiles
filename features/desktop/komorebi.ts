import { feature } from "@adrifer/winix";
import { dotfile, userProfile } from "../../lib/dotfiles.ts";

export const komorebi = feature("komorebi", ({ windows }) => {
  const komorebiPackage = windows.package("LGUG2Z.komorebi");
  const whkdPackage = windows.package("LGUG2Z.whkd");
  // Config handles used as startup arguments also order the startup apps after them.
  const komorebiConfig = dotfile(windows, "komorebi/komorebi.json", { to: userProfile("komorebi.json") });
  const barConfig = dotfile(windows, "komorebi/komorebi.bar.json", { to: userProfile("komorebi.bar.json") });
  const appRules = dotfile(windows, "komorebi/applications.json", { to: userProfile("applications.json") });
  const whkdConfig = dotfile(windows, "komorebi/whkdrc", { to: userProfile(".config/whkdrc") });
  const startWhkd = dotfile(windows, "komorebi/start-whkd.ps1", {
    to: userProfile(".config/komorebi/start-whkd.ps1"),
  });
  const fixChromiumOffset = dotfile(windows, "komorebi/fix-chromium-offset.ps1", {
    to: userProfile(".config/komorebi/fix-chromium-offset.ps1"),
  });

  // Logon tasks: they start right after sign-in instead of after every other
  // startup entry, like the Startup folder.
  windows.startup.app("komorebi", {
    // A GUI-subsystem launcher: no window to style.
    executable: windows.knownFolder.programFiles("komorebi/bin/komorebic-no-console.exe"),
    arguments: ["start", "--bar", "--config", komorebiConfig],
    dependsOn: [komorebiPackage, barConfig, appRules],
  });
  windows.startup.app("whkd", {
    // winget's PowerShell is an MSIX package: start it through its app execution
    // alias (a bare "pwsh.exe" can be ambiguous while a classic copy is installed).
    executable: windows.knownFolder.localAppData("Microsoft/WindowsApps/pwsh.exe"),
    arguments: [
      "-NoLogo", "-NoProfile", "-NonInteractive", "-File", startWhkd,
    ],
    // No console window at all (pwsh -WindowStyle Hidden still flashes one).
    windowStyle: "hidden",
    dependsOn: [whkdPackage, whkdConfig, fixChromiumOffset],
  });
});
