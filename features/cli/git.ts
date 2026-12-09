import { feature } from "@adrifer/winix";
import { identity } from "../../lib/constants.ts";
import { gitIni, type GitSettings } from "../../lib/git.ts";
import { work } from "../../roles/work.ts";

/** Git and the GitHub CLI. */
export const git = feature("git", ({ home, windows }) => {
  // One settings object for both: Home Manager's git module and Windows' .gitconfig.
  const settings: GitSettings = {
    core: { symlinks: true },
    init: { defaultBranch: "main" },
    user: identity.personal,
    ...(work.isActive && {
      credential: { "https://dev.azure.com": { useHttpPath: true } },
    }),
  };

  windows.package("Git.Git");
  windows.package("GitHub.cli");
  windows.file.text(windows.knownFolder.userProfile(".gitconfig"), gitIni(settings));

  home.packages("gh");
  home.program("git", {
    settings,
    ...(work.isActive && {
      includes: [
        {
          condition: "gitdir:~/work/",
          contents: { user: identity.work },
        },
      ],
    }),
  });
});
