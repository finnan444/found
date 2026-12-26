/**
 * Owner view and the GEDCOM details it relies on. Fictional people only.
 */
import { expect, test } from "bun:test";
import { parseGedcomToArchive, projectToOwnerBundle, projectToPublicBundle } from "../src";

// Ada and Tobias are living; her parents Rowland and Edith are long dead.
const GEDCOM = [
  "0 HEAD",
  "1 CHAR UTF-8",
  "0 @I1@ INDI",
  "1 NAME Ada /Harrow/",
  "2 GIVN Ada",
  "2 SURN Harrow",
  "2 _MARNM Lindholm",
  "1 SEX F",
  "1 BIRT",
  "2 DATE 3 MAR 1990",
  "2 PLAC Northmere",
  "3 MAP",
  "4 LATI N54.5",
  "4 LONG W2.25",
  "1 RELI quaker",
  "1 NOTE Keeps the family letters.",
  "1 FAMS @F1@",
  "1 FAMC @F2@",
  "0 @I2@ INDI",
  "1 NAME Tobias /Lindholm/",
  "1 SEX M",
  "1 BIRT",
  "2 DATE 1988",
  "1 FAMS @F1@",
  "0 @I3@ INDI",
  "1 NAME Rowland /Harrow/",
  "1 SEX M",
  "1 BIRT",
  "2 DATE 1901",
  "1 DEAT",
  "2 DATE 1970",
  "2 CAUS Pneumonia",
  "1 NOTE Ran the mill.",
  "1 SOUR @S1@",
  "2 PAGE p. 4",
  "1 FAMS @F2@",
  "0 @I4@ INDI",
  "1 NAME Edith /Marsh/",
  "2 GIVN Edith",
  "2 SURN Marsh",
  "2 _MARNM Harrow",
  "1 SEX F",
  "1 BIRT",
  "2 DATE 1903",
  "2 PLAC Eastwick",
  "3 MAP",
  "4 LATI S12.5",
  "4 LONG E30",
  "1 DEAT",
  "2 DATE 1980",
  "1 FAMS @F2@",
  "0 @F1@ FAM",
  "1 HUSB @I2@",
  "1 WIFE @I1@",
  "1 MARR",
  "2 DATE 2012",
  "1 DIV",
  "2 DATE 2019",
  "0 @F2@ FAM",
  "1 HUSB @I3@",
  "1 WIFE @I4@",
  "1 CHIL @I1@",
  "1 MARR",
  "2 DATE 1925",
  "1 DIV",
  "2 DATE 1950",
  "0 @S1@ SOUR",
  "1 TITL Parish register",
  "0 TRLR",
].join("\n");

const { archive } = parseGedcomToArchive(GEDCOM);
const person = (id: string) => archive.people.find((p) => p.id === id)!;

test("GEDCOM import keeps map coordinates, married name, religion, cause of death and divorce", () => {
  const ada = person("p_I1");
  expect(ada.nameVariants).toEqual(["Ada Lindholm"]);
  expect(ada.privateNotes).toEqual(["Keeps the family letters.", "Religion: quaker"]);

  const place = (id?: string) => archive.places.find((p) => p.id === id)!;
  expect([place(ada.birthPlaceId).lat, place(ada.birthPlaceId).lng, place(ada.birthPlaceId).precision]).toEqual([54.5, -2.25, "city"]);
  expect([place(person("p_I4").birthPlaceId).lat, place(person("p_I4").birthPlaceId).lng]).toEqual([-12.5, 30]);

  expect(archive.events.find((e) => e.kind === "death" && e.personIds[0] === "p_I3")!.privateDescription).toBe("Cause: Pneumonia");

  const divorces = archive.events.filter((e) => e.kind === "divorce");
  expect(divorces.map((e) => [e.personIds.slice().sort().join("+"), e.date?.sortYear])).toEqual([
    ["p_I1+p_I2", 2019],
    ["p_I3+p_I4", 1950],
  ]);
  expect(
    archive.relationships.filter((r) => r.kind === "spouse").map((r) => [r.startDate?.sortYear, r.endDate?.sortYear]),
  ).toEqual([
    [2012, 2019],
    [1925, 1950],
  ]);
});

test("MAP digits decide the precision: four decimals is a surveyed spot, fewer a settlement centre", () => {
  const precision = (lati: string, long: string) =>
    parseGedcomToArchive(`0 @I1@ INDI\n1 NAME A /B/\n1 BURI\n2 PLAC Somewhere\n3 MAP\n4 LATI ${lati}\n4 LONG ${long}`)
      .archive.places[0]?.precision;
  expect(precision("N54.50012", "W2.25034")).toBe("exact");
  expect(precision("N54.50012", "W2.25")).toBe("city");
  expect(precision("N54", "W2")).toBe("city");
});

test("a settlement pin is lent to the same label without a MAP; a surveyed spot never is", () => {
  const ged = (lati: string, long: string) =>
    parseGedcomToArchive(
      [
        "0 @I1@ INDI",
        "1 NAME A /B/",
        "1 BIRT",
        "2 PLAC Eastwick",
        "3 MAP",
        `4 LATI ${lati}`,
        `4 LONG ${long}`,
        "1 DEAT",
        "2 DATE 1950",
        "2 PLAC Eastwick",
      ].join("\n"),
    ).archive;
  const town = ged("S12.5", "E30");
  expect(town.places).toHaveLength(1);
  expect(town.people[0]!.deathPlaceId).toBe(town.people[0]!.birthPlaceId);

  const grave = ged("S12.50012", "E30.00034");
  expect(grave.places.map((p) => p.lat)).toEqual([-12.50012, undefined]);
});

test("a malformed or out-of-range MAP is ignored", () => {
  for (const [lati, long] of [["N95", "E10"], ["north", "E10"], ["N10", "E190"], ["N10", ""]]) {
    const { archive: a } = parseGedcomToArchive(
      `0 @I1@ INDI\n1 NAME A /B/\n1 BIRT\n2 PLAC Somewhere\n3 MAP\n4 LATI ${lati}\n4 LONG ${long}`,
    );
    expect(a.places[0]?.lat).toBeUndefined();
  }
});

test("owner bundle shows the living in full and carries working notes", () => {
  const owner = projectToOwnerBundle(archive, { referenceYear: 2026 });
  expect(owner.projectionMode).toBe("family-passcode");
  expect(owner.people.some((p) => p.isRedactedPlaceholder)).toBe(false);

  const ada = owner.people.find((p) => p.id === "p_I1")!;
  expect(ada.isLiving).toBe(true);
  expect(ada.displayName).toBe("Ada Harrow");
  expect(ada.birth?.sortYear).toBe(1990);
  expect(ada.summary).toBe("Keeps the family letters.\n\nReligion: quaker");
  expect(owner.places.find((p) => p.id === ada.birthPlaceId)?.lat).toBe(54.5);

  const rowland = owner.people.find((p) => p.id === "p_I3")!;
  expect(rowland.isLiving).toBe(false);
  expect(rowland.summary).toBe("Ran the mill.");
  expect(owner.sources).toHaveLength(1);
  expect(rowland.sourceIds).toEqual([owner.sources[0]!.id]);

  expect(owner.events).toHaveLength(archive.events.length);
  expect(owner.events.find((e) => e.kind === "death" && e.personIds[0] === "p_I3")?.description).toBe("Cause: Pneumonia");
  expect(owner.stats.livingRedactedCount).toBe(0);
});

test("the public projection still withholds the living and publishes the new details only for the dead", () => {
  const publicBundle = projectToPublicBundle(archive, { mode: "public-strict", referenceYear: 2026 });
  const serialized = JSON.stringify(publicBundle);
  for (const secret of ["Ada", "Tobias", "Lindholm", "Northmere", "54.5", "family letters", "quaker", "Ran the mill", "Pneumonia", "2019"]) {
    expect(serialized).not.toContain(secret);
  }
  expect(publicBundle.people.filter((p) => p.isRedactedPlaceholder).map((p) => p.id).sort()).toEqual(["p_I1", "p_I2"]);
  expect(publicBundle.events.every((e) => e.personIds.every((id) => id === "p_I3" || id === "p_I4"))).toBe(true);

  const edith = publicBundle.people.find((p) => p.id === "p_I4")!;
  expect(edith.nameVariants).toEqual(["Edith Harrow"]);
  expect(publicBundle.places.find((p) => p.id === edith.birthPlaceId)?.lat).toBe(-12.5);
  expect(publicBundle.events.filter((e) => e.kind === "divorce").map((e) => e.date?.sortYear)).toEqual([1950]);
  expect(publicBundle.relationships.find((r) => r.kind === "spouse" && r.fromId === "p_I3")?.endDate?.sortYear).toBe(1950);
});
