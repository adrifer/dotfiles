import { feature } from "@adrifer/winix";
import { dotfile, localAppData } from "../../lib/dotfiles.ts";

export const neovim = feature("neovim", ({ home, windows }) => {
  home.packages("neovim");
  home.env({ EDITOR: "nvim" });
  dotfile(home, "nvim");

  // Machine-wide MSI (Neovim has no per-user installer), so upgrades ask for UAC.
  windows.package("Neovim.Neovim");
  windows.env.set("EDITOR", "nvim");
  dotfile(windows, "nvim", { to: localAppData("nvim") });
});
