import { feature } from "@adrifer/winix";
import { npmGlobals } from "../../lib/npm.ts";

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
export const t3Server = feature("t3-server", ({ home }) => {
  npmGlobals(home, "t3");
});
