type GitValue = string | number | boolean;
type GitEntry = GitValue | readonly GitValue[];
type GitSection = Record<string, GitEntry | Record<string, GitEntry>>;

/**
 * Git settings in Home Manager's `programs.git.settings` shape: sections of
 * keys, where a nested object is a subsection (`credential."https://…"`).
 */
export type GitSettings = Record<string, GitSection>;

/**
 * Renders `GitSettings` as a .gitconfig, so one settings object serves Home
 * Manager and Windows. Subsections become `[section "name"]` after their
 * section; arrays become repeated keys.
 */
export function gitIni(settings: GitSettings): string {
  return Object.entries(settings)
    .flatMap(([section, entries]) => {
      const keys = Object.entries(entries).filter(([, value]) => !isSubsection(value));
      const subsections = Object.entries(entries).filter(([, value]) => isSubsection(value));
      return [
        ...(keys.length > 0 ? [block(section, keys as [string, GitEntry][])] : []),
        ...subsections.map(([name, value]) =>
          block(`${section} "${name}"`, Object.entries(value as Record<string, GitEntry>)),
        ),
      ];
    })
    .join("\n\n") + "\n";
}

function isSubsection(value: GitSection[string]): boolean {
  return typeof value === "object" && !Array.isArray(value);
}

function block(header: string, entries: [string, GitEntry][]): string {
  const lines = entries.flatMap(([key, value]) =>
    (Array.isArray(value) ? value : [value]).map((item) => `\t${key} = ${item}`),
  );
  return [`[${header}]`, ...lines].join("\n");
}
