import { nix, type HomeHelper } from "@adrifer/winix";

/** The .NET SDK package for every Linux and macOS host. */
export const dotnetSdk = "dotnet-sdk_10";

/** A .NET tool package and the command it installs. */
export interface DotnetTool {
  pkg: string;
  bin: string;
}

/**
 * Installs .NET global tools into ~/.dotnet/tools during Home Manager
 * activation (Linux, WSL, macOS) when `<bin> --version` fails, reinstalling a
 * broken one. Tools update themselves otherwise.
 *
 * Self-contained like `npmGlobals`: every call also declares the SDK, its
 * DOTNET_ROOT and the tools folder on PATH, which Winix merges into one copy.
 *
 * ```ts
 * dotnetTools(home, { pkg: "Aspire.Cli", bin: "aspire" });
 * ```
 */
export function dotnetTools(home: HomeHelper, ...tools: DotnetTool[]): void {
  dotnetSetup(home);

  for (const { pkg, bin } of tools) {
    const dotnet = `\${pkgs.${dotnetSdk}}/bin/dotnet`;
    const listed = pkg.toLowerCase().replace(/\./g, "\\.");
    home.activation(`installDotnetTool_${bin.replace(/[^a-zA-Z0-9]+/g, "_")}`, {
      script: `
      export DOTNET_CLI_HOME="\${config.home.homeDirectory}"
      export PATH="\${pkgs.${dotnetSdk}}/bin:$PATH"
      tool="\${config.home.homeDirectory}/.dotnet/tools/${bin}"

      if ! "$tool" --version >/dev/null 2>&1; then
        if ${dotnet} tool list --global | grep -qi '^${listed} '; then
          ${dotnet} tool uninstall --global ${pkg}
        fi
        ${dotnet} tool install --global ${pkg}
      fi
    `,
    });
  }
}

/** Identical on every call: keep it here, never copy it into a feature. */
function dotnetSetup(home: HomeHelper): void {
  home.packages(nix.pkg(dotnetSdk));
  home.env({
    DOTNET_ROOT: nix.pkgPath(dotnetSdk, "share/dotnet"),
    DOTNET_ROOT_X64: nix.pkgPath(dotnetSdk, "share/dotnet"),
  });
  home.path(nix.homePath(".dotnet/tools"));
}
