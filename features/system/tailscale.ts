import { feature } from "@adrifer/winix";
import { adrifer } from "./user-adrifer.ts";

export const tailscale = feature("tailscale", ({ nixos }) => {
  nixos.service("tailscale", {
    openFirewall: true,
    // Lets my user manage Tailscale Serve without sudo (`t3 pair --tailscale`).
    extraSetFlags: [`--operator=${adrifer.name}`],
  });
});
