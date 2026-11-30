import { existsSync, statSync } from "node:fs";
import {
  windows as windowsHelpers,
  type HomeHelper,
  type ResourceHandle,
  type WindowsHelper,
  type WinFileOpts,
  type WinFilePath,
} from "@adrifer/winix";

const configDirectory = new URL("../config/", import.meta.url);

/** Windows folders for `dotfile(windows, …, { to })`. */
export const localAppData = (path?: string) => windowsHelpers.knownFolder.localAppData(path);
export const userProfile = (path?: string) => windowsHelpers.knownFolder.userProfile(path);

export interface HomeDotfileOpts {
  /** Replace an existing file at the target. */
  force?: boolean;
}

export interface WindowsDotfileOpts extends WinFileOpts {
  /** Where the link goes. */
  to: WinFilePath;
}

/**
 * Links an application config from `config/` into place, live: editing the
 * file in the checkout changes it on the machine.
 *
 * Linux, WSL and macOS: `~/.config/<source>`. A folder is linked file by file.
 * ```ts
 * dotfile(home, "nvim");
 * dotfile(home, "btop", "yazi");
 * dotfile(home, "herdr/config.toml", { force: true });
 * ```
 *
 * Windows: the target differs for every tool, so `to` is required.
 * ```ts
 * dotfile(windows, "nvim", { to: localAppData("nvim") });
 * ```
 */
export function dotfile(home: HomeHelper, ...sources: string[]): void;
export function dotfile(home: HomeHelper, source: string, opts: HomeDotfileOpts): void;
export function dotfile(windows: WindowsHelper, source: string, opts: WindowsDotfileOpts): ResourceHandle;
export function dotfile(
  helper: HomeHelper | WindowsHelper,
  ...args: (string | HomeDotfileOpts | WindowsDotfileOpts)[]
): ResourceHandle | void {
  if ("knownFolder" in helper) {
    const [source, opts] = args as [string, WindowsDotfileOpts];
    const { to, ...fileOpts } = opts;
    checkSource(source);
    return helper.file.symlink(
      to,
      `./config/${source}`,
      Object.keys(fileOpts).length > 0 ? fileOpts : undefined,
    );
  }

  const last = args.at(-1);
  const opts = typeof last === "object" ? (args.pop() as HomeDotfileOpts) : {};
  for (const source of args as string[]) {
    const folder = checkSource(source).isDirectory();
    helper.configFiles({
      [source]: helper.symlink(`./config/${source}`, {
        ...(folder && { recursive: true }),
        ...opts,
      }),
    });
  }
}

/** Fails evaluation (and `winix check`) on a typo instead of linking nothing. */
function checkSource(source: string) {
  const path = new URL(source, configDirectory);
  if (!existsSync(path)) {
    throw new Error(`dotfile(): config/${source} does not exist`);
  }
  return statSync(path);
}
