import { feature, nix } from "@adrifer/winix";
import { nodejs, npmSetup } from "../../lib/npm.ts";

export const javascript = feature("javascript", ({ home, windows }) => {
  // Windows: Node through NVM for Windows, which updates itself.
  windows.package("CoreyButler.NVMforWindows", { version: "any" });

  home.packages(
    // Bun from GitHub releases: nixpkgs is behind the latest release.
    nix.binaryRelease({
      name: "bun",
      version: "1.5.0",
      binary: "bun",
      urlTemplate:
        "https://github.com/oven-sh/bun/releases/download/bun-v{version}/{file}",
      platforms: {
        "x86_64-linux": {
          file: "bun-linux-x64-baseline.zip",
          hash: "sha256-leV+7L4V1FcLA1O60Onu4zZWyKTlM67oZ3ga2+LacB0=",
          binary: "bun-linux-x64-baseline/bun",
        },
        "aarch64-linux": {
          file: "bun-linux-aarch64.zip",
          hash: "sha256-JPAjC8twdHz0iSAZeiK6TgV9Z2NjgaOnZLanf3Bi8Vk=",
          binary: "bun-linux-aarch64/bun",
        },
        "x86_64-darwin": {
          file: "bun-darwin-x64-baseline.zip",
          hash: "sha256-SmgMZ8JTTq1GRUbvMvVBp03mVZeQ/5h24CnpN9DfxOw=",
          binary: "bun-darwin-x64-baseline/bun",
        },
        "aarch64-darwin": {
          file: "bun-darwin-aarch64.zip",
          hash: "sha256-8ZTCyXwYzzseVbW+hrzG8x2PthThltomaYbfRAJ+bmc=",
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
