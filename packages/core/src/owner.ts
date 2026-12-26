/**
 * Owner view: the whole private archive, shaped as a bundle the viewer can draw.
 *
 * This is NOT a publication path. `projectToPublicBundle()` stays the only way
 * to build anything that leaves the owner's machine. An owner bundle names
 * living people and carries unreviewed notes, so it is stamped
 * `family-passcode`: the built-site scanner refuses such a bundle unless the
 * deploy is explicitly gated, and the dev server only ever serves it from the
 * gitignored `.local-data/local-preview/`.
 */
import { computeMigrationCorridors } from "./places";
import { explainLivingStatuses } from "./privacy";
import { isPublicMediaPath } from "./pii";
import type {
  BundleStats,
  FuzzyDate,
  PrivateArchive,
  PublicPerson,
  PublishedBundle,
  PublishedBundleData,
} from "./schema";
import { validatePublishedBundle } from "./validate";

const filled = (s?: string): string | undefined => (s?.trim() ? s : undefined);

export function projectToOwnerBundle(
  archive: PrivateArchive,
  opts: { referenceYear: number },
): PublishedBundle {
  const statuses = explainLivingStatuses(archive, opts.referenceYear);
  const placeIds = new Set(archive.places.map((p) => p.id));
  const sourceIds = new Set(archive.sources.map((s) => s.id));
  const place = (id?: string) => (id && placeIds.has(id) ? id : undefined);
  const refs = (ids?: string[]) => {
    const kept = ids?.filter((id) => sourceIds.has(id));
    return kept?.length ? kept : undefined;
  };

  const people: PublicPerson[] = archive.people.map((p) => ({
    id: p.id,
    ahnentafel: p.ahnentafel,
    generation: p.generation,
    branch: filled(p.branch),
    displayName: filled(p.displayName) ?? "Unnamed Relative",
    givenName: filled(p.givenName),
    surname: filled(p.surname),
    maidenName: filled(p.maidenName),
    nameVariants: p.nameVariants?.filter((n) => n.trim()),
    sex: p.sex,
    isLiving: statuses.get(p.id)?.status !== "deceased",
    birth: p.birth,
    death: p.death,
    birthPlaceId: place(p.birthPlaceId),
    deathPlaceId: place(p.deathPlaceId),
    burialPlaceId: place(p.burialPlaceId),
    occupation: filled(p.occupation),
    epistemic: p.epistemic,
    researchStatus: p.researchStatus,
    confidence: p.confidence,
    // The owner reads their own working text: reviewed biography first, then the
    // research summary, then raw notes.
    summary:
      filled(p.publicSummary?.text) ??
      filled(p.privateSummary) ??
      filled(p.privateNotes?.filter((n) => n.trim()).join("\n\n")),
    warmWith: filled(p.reviewedWarmWith?.text) ?? filled(p.warmWith),
    tags: p.tags,
    notableHighlight: filled(p.reviewedHighlight?.text) ?? filled(p.notableHighlight),
    significance: p.significance,
    contradictions: p.contradictions?.map((c) => ({
      id: c.id,
      title: c.title,
      claim: c.claim,
      resolution: c.resolution,
      status: c.status,
      sourceIds: refs(c.sourceIds),
    })),
    sourceIds: refs(p.sourceIds),
  }));

  const personIds = new Set(people.map((p) => p.id));
  const known = (ids: string[]) => ids.filter((id) => personIds.has(id));

  const relationships = archive.relationships
    .filter((r) => personIds.has(r.fromId) && personIds.has(r.toId))
    .map((r) => ({
      id: r.id,
      fromId: r.fromId,
      toId: r.toId,
      kind: r.kind,
      startDate: r.startDate,
      endDate: r.endDate,
      placeId: place(r.placeId),
      epistemic: r.epistemic,
      sourceIds: refs(r.sourceIds),
    }));

  const events = archive.events
    .map((e) => ({
      id: e.id,
      personIds: known(e.personIds),
      kind: e.kind,
      date: e.date,
      placeId: place(e.placeId),
      placeLabel: filled(e.placeLabel),
      description: filled(e.reviewedDescription?.text) ?? filled(e.privateDescription),
      epistemic: e.epistemic,
      sourceIds: refs(e.sourceIds),
    }))
    .filter((e) => e.personIds.length);

  const sources = archive.sources.map((s) => ({
    ...s,
    personIds: s.personIds && known(s.personIds),
  }));

  // The viewer only loads media from the bundle's own evidence/ folder.
  const media = archive.media.flatMap((m) => {
    const mentions = known(m.mentions ?? []);
    const caption = filled(m.reviewedCaption?.text) ?? filled(m.privateCaption);
    if (!caption || !mentions.length || !isPublicMediaPath(m.src)) return [];
    return [
      {
        id: m.id,
        category: m.category,
        src: m.src,
        mimeType: m.mimeType,
        caption,
        mentions,
        date: m.date,
        placeId: place(m.placeId),
        sourceId: m.sourceId && sourceIds.has(m.sourceId) ? m.sourceId : undefined,
      },
    ];
  });

  const stories = (archive.stories ?? []).map((s) => ({
    id: s.id,
    title: s.title,
    subtitle: s.subtitle,
    era: s.era,
    region: s.region,
    tag: s.tag,
    personIds: known(s.personIds),
    placeIds: s.placeIds.filter((id) => placeIds.has(id)),
    summary: s.summary,
    body: s.body,
    citations: s.citations,
  }));

  const prompts = new Map(archive.mysteries?.map((m) => [m.personId, filled(m.reviewedPrompt?.text)]));
  const mysteries = people
    .filter((p) => p.warmWith && (p.researchStatus === "cold" || p.researchStatus === "partial"))
    .map((p) => ({
      id: "m_" + p.id,
      personId: p.id,
      generation: p.generation,
      personName: p.displayName,
      branch: p.branch,
      prompt: prompts.get(p.id) ?? "What can we establish about " + p.displayName + "?",
      whatWouldUnlock: p.warmWith!,
      priority: p.researchStatus === "cold" ? ("high" as const) : ("medium" as const),
      regionHint: archive.places.find((pl) => pl.id === p.birthPlaceId)?.canonicalName,
      eraHint: p.birth?.raw,
    }));

  const usedPlaces = new Set(
    [
      ...people.flatMap((p) => [p.birthPlaceId, p.deathPlaceId, p.burialPlaceId]),
      ...relationships.map((r) => r.placeId),
      ...events.map((e) => e.placeId),
      ...media.map((m) => m.placeId),
      ...stories.flatMap((s) => s.placeIds),
    ].filter(Boolean),
  );
  const places = archive.places.filter((p) => usedPlaces.has(p.id));
  const corridors = computeMigrationCorridors(people, events, places, relationships);

  const stats: BundleStats = {
    totalPeople: people.length,
    livingRedactedCount: 0,
    maxGeneration: 0,
    byGeneration: {},
    byStatus: {},
    byEpistemic: {},
    byCountry: {},
    byCentury: {},
    placeCount: places.length,
    eventCount: events.length,
    mediaCount: media.length,
    sourceCount: sources.length,
    mysteryCount: mysteries.length,
    storyCount: stories.length,
  };
  const count = (record: Record<string, number>, key?: string | number) => {
    if (key != null) record[key] = (Object.hasOwn(record, key) ? record[key]! : 0) + 1;
  };
  const include = (d?: FuzzyDate) => {
    const lo = d?.earliestYear ?? d?.sortYear,
      hi = d?.latestYear ?? d?.sortYear;
    if (lo != null) stats.earliestYear = Math.min(stats.earliestYear ?? lo, lo);
    if (hi != null) stats.latestYear = Math.max(stats.latestYear ?? hi, hi);
  };
  const countryOf = new Map(places.map((p) => [p.id, p.country]));
  for (const p of people) {
    count(stats.byGeneration, p.generation);
    stats.maxGeneration = Math.max(stats.maxGeneration, p.generation ?? 0);
    count(stats.byStatus, p.researchStatus);
    count(stats.byEpistemic, p.epistemic);
    count(stats.byCountry, countryOf.get(p.birthPlaceId ?? ""));
    if (p.birth?.sortYear) count(stats.byCentury, Math.floor(p.birth.sortYear / 100) * 100 + "s");
    include(p.birth);
    include(p.death);
  }
  for (const e of events) include(e.date);

  const bundle: PublishedBundleData = {
    kind: "published-bundle",
    schemaVersion: archive.schemaVersion,
    archiveId: archive.archiveId,
    title: filled(archive.title) ?? "Family archive",
    subtitle: filled(archive.subtitle),
    probandId: personIds.has(archive.probandId) ? archive.probandId : (people[0]?.id ?? ""),
    projectionMode: "family-passcode",
    generatedAt: archive.generatedAt,
    people,
    relationships,
    events,
    sources,
    places,
    media,
    stories,
    mysteries,
    corridors,
    stats,
  };
  // JSON round trip drops the undefined optionals the validator rejects.
  return validatePublishedBundle(JSON.parse(JSON.stringify(bundle)));
}
