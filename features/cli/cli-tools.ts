import { feature, nix } from "@adrifer/winix";
import { dotfile } from "../../lib/dotfiles.ts";

/**
 * Everyday command-line tools without a feature of their own (Linux, WSL and
 * macOS). Tools with settings or a Windows side have their own feature:
 * eza, git (gh), lazygit, neovim, starship, zoxide, fzf, herdr.
 */
export const cliTools = feature("cli-tools", ({ home }) => {
  home.packages(
    "wget",
    "curl",
    "bat",
    "tree",
    "fastfetch",
    "btop",
    "unzip",
    "yazi",
    "superfile",
    "powershell",
    "ripgrep",
    "fd",
    "jq",
    "openssl",
    "icu",
    "mkcert",
    "nssTools",
    "nixfmt",
    "nixd",
    nix.expr(
      "(pkgs.stable.azure-cli.withExtensions [ pkgs.stable.azure-cli.extensions.azure-devops ])",
    ),
    "python3",
    "gnumake",
  );
  dotfile(home, "btop", "yazi");
});
