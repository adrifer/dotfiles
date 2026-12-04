import { feature, nix } from "@adrifer/winix";
import { npmGlobals } from "../../lib/npm.ts";
import { agentSkills } from "../../lib/skills.ts";
import { adrifer } from "../system/user-adrifer.ts";

// AI coding tools, one feature per tool so hosts (and skills) can pick them.
// They all update themselves.

/** GitHub Copilot CLI: winget on Windows, npm on Linux and macOS. */
export const copilot = feature("copilot", ({ home, windows }) => {
  windows.package("GitHub.Copilot", { version: "any" });
  npmGlobals(home, "@github/copilot");
});

/** OpenAI Codex CLI (Linux and macOS). */
export const codex = feature("codex", ({ home }) => {
  npmGlobals(home, "@openai/codex");
});

/** Claude Code (Linux and macOS). */
export const claude = feature("claude", ({ home }) => {
  npmGlobals(home, { pkg: "@anthropic-ai/claude-code", bin: "claude" });
});

/** Google Antigravity CLI (`agy`): winget on Windows, nixpkgs on Linux and macOS. */
export const antigravity = feature("antigravity-cli", ({ home, windows }) => {
  windows.package("Google.AntigravityCLI");
  home.packages("antigravity-cli");
});

/**
 * Every skill in skills/ for each AI tool on the host, in the folder it reads
 * per platform. Adjust with `skills.remove(...)`/`skills.add(...)` in a role or
 * host (see lib/skills.ts).
 */
export const skills = agentSkills({
  claude: { feature: claude, home: ".claude/skills" },
  codex: { feature: codex, home: ".codex/skills" },
  copilot: { feature: copilot, home: ".copilot/skills", windows: ".copilot/skills" },
  antigravity: { feature: antigravity, home: ".gemini/config/skills", windows: ".gemini/config/skills" },
});

/** T3 Code desktop app on Windows, started automatically at sign-in. */
export const t3App = feature("t3-app", ({ windows }) => {
  // T3 Code updates itself; ensure it is installed without pinning its version.
  const t3Code = windows.package("T3Tools.T3Code", { version: "any" });
  windows.startup.shortcut("T3 Code (Beta)", {
    executable: windows.knownFolder.localAppData("Programs/t3code/T3 Code (Beta).exe"),
    dependsOn: [t3Code],
  });
});

/** T3 server via npm on Linux, WSL and macOS. */
export const t3Server = feature("t3-server", ({ home, nixos, platforms }) => {
  npmGlobals(home, "t3");

  if (platforms.nixos.isActive) {
    // `t3 up` installs a systemd user service and refuses to unless lingering
    // is on, so the service keeps running without a login session.
    nixos({ users: { users: { [adrifer.name]: { linger: true } } } });

    // Shared libraries required by T3's bundled chrome-headless-shell on NixOS.
    nixos.program("nix-ld", {
      libraries: [
        nix.pkg("glib"),
        nix.pkg("nspr"),
        nix.pkg("nss"),
        nix.pkg("at-spi2-core"),
        nix.pkg("dbus"),
        nix.pkg("libx11"),
        nix.pkg("libxcomposite"),
        nix.pkg("libxdamage"),
        nix.pkg("libxext"),
        nix.pkg("libxfixes"),
        nix.pkg("libxrandr"),
        nix.pkg("libgbm"),
        nix.pkg("expat"),
        nix.pkg("libxcb"),
        nix.pkg("libxkbcommon"),
        nix.pkg("systemdLibs"),
        nix.pkg("alsa-lib"),
      ],
    });
  }
});
