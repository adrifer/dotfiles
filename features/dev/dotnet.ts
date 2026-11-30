import { feature, nix } from "@adrifer/winix";
import { dotnetTools } from "../../lib/dotnet.ts";

export const dotnet = feature("dotnet", ({ home, nixos }) => {
  nixos.program("nix-ld", {
    libraries: [nix.pkg("stdenv.cc.cc.lib"), nix.pkg("icu")],
  });
  // Also installs the .NET SDK, with DOTNET_ROOT and ~/.dotnet/tools on PATH.
  dotnetTools(home, { pkg: "Aspire.Cli", bin: "aspire" });
  home.path(nix.homePath(".aspire/bin"));
});
