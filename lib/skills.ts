import { existsSync, readdirSync } from "node:fs";
import { feature, type FragmentEntry, type FragmentFactory } from "@adrifer/winix";
import { userProfile } from "./dotfiles.ts";

const skillsDirectory = new URL("../skills/", import.meta.url);

/** Every folder in skills/ with a SKILL.md. */
const catalog = readdirSync(skillsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/SKILL.md`, skillsDirectory)))
  .map((entry) => entry.name)
  .sort();

/** Where an AI tool reads user skills, per platform it installs on. */
export interface HarnessDirs {
  feature: { readonly isActive: boolean };
  /** Relative to the home folder (Linux, WSL, macOS). */
  home?: string;
  /** Relative to the user profile (Windows). */
  windows?: string;
}

type Names = [name: string, ...names: string[]];
type Harnesses<H> = H | [H, ...H[]];

export interface SkillsFeature<H extends string> extends FragmentFactory<[]> {
  /** Turns skills back on (for some harnesses with `to`). Goes wherever features go. */
  add(...args: Names | [...Names, opts: { to: Harnesses<H> }]): FragmentEntry;
  /** Turns skills off (for some harnesses with `from`). Goes wherever features go. */
  remove(...args: Names | [...Names, opts: { from: Harnesses<H> }]): FragmentEntry;
}

interface Rule {
  kind: "add" | "remove";
  skill: string;
  harness?: string;
  marker: FragmentFactory<[]>;
}

/**
 * The `skills` feature: links every skill in skills/ into each harness's own
 * folder on every host where that harness's feature is active and has a folder
 * for the platform. Roles and hosts adjust it with rules:
 *
 * ```ts
 * skills.remove("bro")                       // off for every harness
 * skills.remove("herdr", { from: "codex" })  // off for Codex only
 * skills.add("bro")                          // back on
 * ```
 *
 * A rule naming a harness beats one naming none; between equals, add wins.
 * Rules for a harness that isn't on the host do nothing.
 *
 * The links are live: edits in the checkout apply at once, and anything a skill
 * writes into its folder is tracked in git (shared across machines on purpose).
 * Copilot also reads ~/.claude/skills, so a skill on for Claude is on for
 * Copilot too. A removed skill's links go on the next switch, on every platform
 * (on Windows, after confirming the plan's "- remove" rows).
 */
export function agentSkills<const T extends Record<string, HarnessDirs>>(harnesses: T): SkillsFeature<keyof T & string> {
  // Rules are empty marker features: including one makes it active on that host.
  const rules = new Map<string, Rule>();

  const rule = (kind: Rule["kind"], args: (string | { to?: unknown; from?: unknown })[]): FragmentEntry => {
    const last = args.at(-1);
    const opts = typeof last === "object" ? last : undefined;
    const names = (opts ? args.slice(0, -1) : args) as string[];
    const scope = opts ? [opts.to ?? opts.from].flat() as string[] : [undefined];

    return names.flatMap((skill) => {
      if (!catalog.includes(skill)) {
        throw new Error(`skills.${kind}("${skill}"): skills/${skill}/SKILL.md does not exist`);
      }
      return scope.map((harness) => {
        if (harness !== undefined && !(harness in harnesses)) {
          throw new Error(`skills.${kind}("${skill}"): unknown harness "${harness}"`);
        }
        const id = `skills:${kind}:${skill}${harness === undefined ? "" : `@${harness}`}`;
        let entry = rules.get(id);
        if (!entry) {
          entry = { kind, skill, harness, marker: feature(id, () => {}) };
          rules.set(id, entry);
        }
        return entry.marker();
      });
    });
  };

  const enabled = (skill: string, harness: string): boolean => {
    const active = [...rules.values()].filter(
      (r) => r.skill === skill && (r.harness === undefined || r.harness === harness) && r.marker.isActive,
    );
    const scoped = active.filter((r) => r.harness !== undefined);
    const deciding = scoped.length > 0 ? scoped : active;
    return deciding.length === 0 || deciding.some((r) => r.kind === "add");
  };

  const skills = feature("skills", ({ home, windows, platforms }) => {
    const onWindows = platforms.windows.isActive;
    const homeFiles: Parameters<typeof home.files>[0] = {};

    for (const [name, harness] of Object.entries(harnesses)) {
      const dir = onWindows ? harness.windows : harness.home;
      if (dir === undefined || !harness.feature.isActive) continue;
      for (const skill of catalog.filter((skill) => enabled(skill, name))) {
        if (onWindows) {
          windows.file.symlink(userProfile(`${dir}/${skill}`), `./skills/${skill}`);
        } else {
          homeFiles[`${dir}/${skill}`] = home.symlink(`./skills/${skill}`);
        }
      }
    }

    if (Object.keys(homeFiles).length > 0) home.files(homeFiles);
  });

  return Object.assign(skills, {
    add: (...args: Parameters<SkillsFeature<string>["add"]>) => rule("add", args),
    remove: (...args: Parameters<SkillsFeature<string>["remove"]>) => rule("remove", args),
  }) as SkillsFeature<keyof T & string>;
}
