import { nix, type HomeHelper } from "@adrifer/winix";

/** The Node.js package for every Linux and macOS host. */
export const nodejs = "nodejs_24";

/** An npm package; give `bin` when its command isn't the package name. */
export type NpmGlobal = string | { pkg: string; bin: string };

/**
 * Installs npm packages globally into ~/.npm-global during Home Manager
 * activation (Linux, WSL, macOS), only when their command is missing: they
 * update themselves. Missing ones share one `npm i -g`.
 *
 * Self-contained: every call also declares what npm globals need (Node, the
 * prefix and its PATH entry, a writable npmrc). Winix merges identical
 * declarations, so a host gets one copy however many features call this.
 *
 * ```ts
 * npmGlobals(home, "t3");
 * npmGlobals(home, "@openai/codex", { pkg: "@anthropic-ai/claude-code", bin: "claude" });
 * ```
 */
export function npmGlobals(home: HomeHelper, ...packages: NpmGlobal[]): void {
  npmSetup(home);

  const entries = packages.map(normalize);
  if (entries.length === 0) return;
  const checks = entries.map(({ pkg, bin }) =>
    `if [ ! -x "\${config.home.homeDirectory}/.npm-global/bin/${bin}" ]; then\n  missing+=('${pkg}')\nfi`,
  );
  const slug = entries.map(({ bin }) => bin.replace(/[^a-zA-Z0-9]+/g, "_")).join("_");

  home.activation(`installNpmGlobal_${slug}`, {
    after: ["writeBoundary", "ensureWritableNpmrc"],
    script: [
      `export NPM_CONFIG_PREFIX="\${config.home.homeDirectory}/.npm-global"`,
      `export PATH="\${pkgs.${nodejs}}/bin:$PATH"`,
      `missing=()`,
      ...checks,
      `if [ ''\${#missing[@]} -gt 0 ]; then`,
      `  run \${pkgs.${nodejs}}/bin/npm i -g "''\${missing[@]}"`,
      `fi`,
    ].join("\n"),
  });
}

/** `@scope/name@version` runs as `name`. */
function normalize(entry: NpmGlobal): { pkg: string; bin: string } {
  if (typeof entry !== "string") return entry;
  const withoutScope = entry.startsWith("@") ? entry.slice(entry.indexOf("/") + 1) : entry;
  const at = withoutScope.indexOf("@");
  return { pkg: entry, bin: at > 0 ? withoutScope.slice(0, at) : withoutScope };
}

/**
 * npm itself: Node, the ~/.npm-global prefix and its PATH entry, and a writable
 * npmrc. `npmGlobals` calls it too; Winix keeps one copy however many features
 * declare it, so keep it here and never copy it into a feature.
 */
export function npmSetup(home: HomeHelper): void {
  home.packages(nodejs);
  home.env({
    NPM_CONFIG_PREFIX: nix.homePath(".npm-global"),
    NPM_CONFIG_USERCONFIG: nix.homePath(".config/npm/npmrc"),
  });
  home.path(nix.homePath(".npm-global/bin"));
  home.activation("ensureWritableNpmrc", {
    script: `
      mkdir -p "\${config.home.homeDirectory}/.config/npm"
      touch "\${config.home.homeDirectory}/.config/npm/npmrc"
      chmod 600 "\${config.home.homeDirectory}/.config/npm/npmrc"
      # Keep this idempotent so repeated activations do not duplicate the setting.
      if ! grep -q '^manage-package-manager-versions=' "\${config.home.homeDirectory}/.config/npm/npmrc"; then
        printf '\\nmanage-package-manager-versions=false\\n' >> "\${config.home.homeDirectory}/.config/npm/npmrc"
      fi
    `,
  });
}
