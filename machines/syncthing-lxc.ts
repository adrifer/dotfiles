import { host, platforms } from "@adrifer/winix";
import { stateVersion } from "../lib/constants.ts";
import { lxc } from "../features/system/lxc.ts";
import { syncthingLxc } from "../features/system/syncthing-lxc.ts";

/** Syncthing server in a NixOS LXC container: system only, no user environment. */
export const syncthing = host(
  "syncthing-lxc",
  platforms.nixos({ stateVersion, homeManager: false }),
  [lxc(), syncthingLxc()],
);
