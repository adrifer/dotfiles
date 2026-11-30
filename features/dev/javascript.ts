import { feature, nix } from "@adrifer/winix";
import { nodejs, npmSetup } from "../../lib/npm.ts";

export const javascript = feature("javascript", ({ home, windows }) => {
  // Windows: Node through NVM for Windows, which updates itself.
  windows.package("CoreyButler.NVMforWindows", { version: "any" });

  home.packages(
    // Temporary workaround until Bun 1.4 is available in nixpkgs.
    nix.binaryRelease({
      name: "bun",
      version: "1.4.0",
      binary: "bun",
      urlTemplate:
        "https://github.com/oven-sh/bun/releases/download/bun-v{version}/{file}",
      platforms: {
        "x86_64-linux": {
          file: "bun-linux-x64-baseline.zip",
          hash: "sha256-GE+0WV8NQBohfPfHjBvEMLqDMU2reouUgFurv3+nCX8=",
          binary: "bun-linux-x64-baseline/bun",
        },
        "aarch64-linux": {
          file: "bun-linux-aarch64.zip",
          hash: "sha256-SxozLuhhmD65O8/m93D/+U4+MbLDiL2uo8jtNeWO7Q4=",
          binary: "bun-linux-aarch64/bun",
        },
        "x86_64-darwin": {
          file: "bun-darwin-x64-baseline.zip",
          hash: "sha256-2pufG0unZsbymXEfON+qmGI+HtnECJaqU9uAPFLsH6A=",
          binary: "bun-darwin-x64-baseline/bun",
        },
        "aarch64-darwin": {
          file: "bun-darwin-aarch64.zip",
          hash: "sha256-xmnpf2Fk4cluBwF0jbmN+ndJKQjL2DlMdVcTSnNd44E=",
          binary: "bun-darwin-aarch64/bun",
        },
      },
      extraInstall: 'ln -s "$out/bin/bun" "$out/bin/bunx"',
      linuxPatchelf: true,
      linuxBuildInputs: ["openssl"],
      meta: {
        description:
          "Fast JavaScript runtime, bundler, transpiler, and package manager",
        homepage: "https://bun.sh",
        license: "mit",
      },
    }),
    nodejs,
    "pnpm",
  );
  home.env({
    // Prevent pnpm from self-downloading the packageManager version from a private project registry.
    PNPM_CONFIG_MANAGE_PACKAGE_MANAGER_VERSIONS: "false",
    PNPM_HOME: nix.homePath(".local/share/pnpm"),
  });
  // npm: the ~/.npm-global prefix, its PATH entry and npmrc.
  npmSetup(home);
  home.path(nix.homePath(".local/share/pnpm"));
});
