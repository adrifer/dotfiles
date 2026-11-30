import { feature } from "@adrifer/winix";
import { dotfile, localAppData } from "../../lib/dotfiles.ts";

export const lazygit = feature("lazygit", ({ home, windows }) => {
  home.packages("lazygit");
  dotfile(home, "lazygit");

  windows.package("JesseDuffield.lazygit");
  dotfile(windows, "lazygit/config.yml", { to: localAppData("lazygit/config.yml") });
});
