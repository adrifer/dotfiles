import { feature } from "@adrifer/winix";
import { dotfile, userProfile } from "../../lib/dotfiles.ts";

export const starship = feature("starship", ({ home, windows }) => {
  // Windows keeps its own powerline theme; the PowerShell profile points
  // STARSHIP_CONFIG at this link.
  windows.package("Starship.Starship");
  dotfile(windows, "starship/starship.windows.toml", { to: userProfile(".config/starship.toml") });

  // Linux and macOS: Home Manager installs starship and writes starship.toml.
  home.program("starship", {
    enableZshIntegration: true,
    settings: {
      add_newline: false,
      format: "$directory$character",
      right_format: "$all",
      character: {
        vicmd_symbol: "[N](bold green)",
      },
      directory: {
        substitutions: {
          "\"trackseries/src/Web\"": "ts-web",
        },
      },
      git_branch: {
        format: "[$symbol$branch(:$remote_branch)](fg:4) ",
      },
      docker_context: {
        disabled: true,
      },
      bun: {
        disabled: true,
      },
      nodejs: {
        detect_files: [
          "package.json",
          ".node-version",
          "!bunfig.toml",
          "!bun.lockb",
        ],
      },
    },
  });
});
