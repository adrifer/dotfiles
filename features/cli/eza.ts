import { feature } from "@adrifer/winix";
import { dotfile } from "../../lib/dotfiles.ts";

/** eza, the shell's `ls` (see shell.ts), on every OS. */
export const eza = feature("eza", ({ home, windows }) => {
  home.packages("eza");
  dotfile(home, "eza");

  windows.package("eza-community.eza");
});
