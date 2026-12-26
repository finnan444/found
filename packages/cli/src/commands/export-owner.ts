/**
 * found export-owner --input=<private.json> [--out=<bundle.json>] [--reference-year=YYYY]
 *
 * Writes the owner view: every person, living ones included, with working
 * notes. For reading your own tree on your own machine with `bun run dev`.
 * It is not a publication path, so the output must stay under a gitignored
 * `.local-data/` directory.
 */

import { resolve, sep } from "node:path";
import { projectToOwnerBundle } from "@found/core";
import { readPrivateArchive } from "../lib/archive-file";
import { CliError, EXIT_USAGE, parseFlags, parseYear, writeFileAtomic } from "../lib/cli-kit";

const DEFAULT_OUT = ".local-data/local-preview/published-bundle.json";

export function runExportOwner(argv: string[]): number {
  const flags = parseFlags(argv, {
    input: { type: "string", required: true },
    out: { type: "string" },
    "reference-year": { type: "string" },
  });
  const out = flags.out ?? DEFAULT_OUT;
  if (!resolve(out).split(sep).includes(".local-data")) {
    throw new CliError(
      `--out must be inside a .local-data/ directory (got ${out}): an owner bundle names living people and is never published.`,
      EXIT_USAGE,
    );
  }
  const referenceYear = parseYear(flags["reference-year"], "reference-year");

  const archive = readPrivateArchive(flags.input);
  const bundle = projectToOwnerBundle(archive, { referenceYear });
  writeFileAtomic(out, JSON.stringify(bundle, null, 2) + "\n");

  const living = bundle.people.filter((p) => p.isLiving).length;
  const located = bundle.places.filter((p) => p.lat != null && p.lng != null).length;
  console.log(`Exported owner bundle (reference year ${referenceYear}) -> ${out}`);
  console.log(
    `  people ${bundle.stats.totalPeople} (${living} living or presumed living, shown in full)` +
      ` · events ${bundle.stats.eventCount} · places ${bundle.stats.placeCount} (${located} with coordinates)` +
      ` · sources ${bundle.stats.sourceCount} · media ${bundle.stats.mediaCount}`,
  );
  console.log("  owner view only: no privacy projection was applied. Do not deploy or share this file.");
  return 0;
}
