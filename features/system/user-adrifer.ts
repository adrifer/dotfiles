import { account } from "@adrifer/winix";
import { stateVersion } from "../../lib/constants.ts";

/**
 * Primary user account. Context-aware: adjusts home directory,
 * system user config, and WSL default user based on platform.
 */
export const adrifer = account.user("adrifer", () => ({
  admin: true,
  shell: "zsh",
  stateVersion,
  wslDefault: true,
}));
