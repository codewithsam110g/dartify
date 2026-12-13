/**
 * The fixture sets of the Dart gates (`pnpm test:dart`): each set is one
 * Transpiler run into its own directory of the generated package.
 */
import fg from "fast-glob";

export const FIXTURE_SETS: Record<string, string[]> = {
  h3: ["def_files/h3/h3.d.ts"],
  leaflet: ["def_files/leaflet/leaflet.d.ts", "def_files/leaflet/geojson.d.ts"],
  s5: fg.sync("def_files/synthetic/s5_emitter/*.d.ts").sort(),
  synthetic: ["def_files/synthetic/probe.d.ts", "def_files/synthetic/s3-complete.d.ts"],
  legacy: fg.sync("def_files/legacy_tests/*.d.ts").sort(),
  three: ["def_files/three/src/Three.Core.d.ts"],
  runtime: ["def_files/synthetic/runtime/probe.d.ts"],
  // Module and export identity (HD-17 to HD-20); see def_files/synthetic/exports/README.md.
  exports: [
    "def_files/synthetic/exports/rooted/entry.d.ts",
    "def_files/synthetic/exports/rooted/callable.d.ts",
  ],
  barrels: ["chain", "rename", "import", "namespace"].map(
    (name) => `def_files/synthetic/exports/barrels/${name}.d.ts`,
  ),
  ambient: ["def_files/synthetic/exports/ambient/ambient.d.ts"],
  ambient_rooted: ["def_files/synthetic/exports/ambient/ambient.d.ts"],
  // Global declarations merged across files (HD-06) and browser type augmentation (HD-22);
  // see def_files/synthetic/globals/README.md.
  globals_merge: ["part1", "part2", "part3"].map((name) => `def_files/synthetic/globals/merge/${name}.d.ts`),
  globals_augment: ["a_window", "b_more"].map((name) => `def_files/synthetic/globals/augment/${name}.d.ts`),
  // Augmentations of core-mapped lib types, a lib type's interface and value in one file, and
  // identical global redeclarations (HD-23, HD-06).
  globals_core: ["a_core", "b_use"].map((name) => `def_files/synthetic/globals/core/${name}.d.ts`),
  globals_companion: ["def_files/synthetic/globals/companion/window.d.ts"],
  globals_redeclared: ["one", "two"].map((name) => `def_files/synthetic/globals/redeclared/${name}.d.ts`),
  // An interface and its constructor-shaped value in different files, in both orders (HD-06).
  globals_split: ["a_counter", "b_counter", "c_window", "d_window"].map(
    (name) => `def_files/synthetic/globals/split/${name}.d.ts`,
  ),
  // The JavaScript Date as a generated JSDate (HD-24): two libraries sharing one (run under dart2js
  // below), a library whose own names are JSDate's, and Date augmentation across files; see
  // def_files/synthetic/dates/README.md.
  runtime_shared: ["first", "second"].map((name) => `def_files/synthetic/runtime/shared/${name}.d.ts`),
  dates_inline: ["def_files/synthetic/dates/inline/collide.d.ts"],
  dates_shared: ["a", "b", "c"].map((name) => `def_files/synthetic/dates/shared/${name}.d.ts`),
  dates_augment: ["one", "two"].map((name) => `def_files/synthetic/dates/augment/${name}.d.ts`),
  // Classes TypeScript cannot construct, and a subclass in another library (CA-16); see
  // def_files/synthetic/construction/README.md.
  construction: ["base", "sub"].map((name) => `def_files/synthetic/construction/${name}.d.ts`),
  // Generic type environments (DAR-009, DAR-010, DAR-011, DAR-021, CA-26): the findings' triggers and
  // the variants of the site classes, nullable function aliases and generic construct signatures (HD-25), with
  // consumer files; see def_files/synthetic/generics/README.md.
  generics: ["triggers", "defaults", "inherit", "nullable", "literals", "thisgeneric", "names", "constructors", "constructors_sub"].map(
    (name) => `def_files/synthetic/generics/${name}.d.ts`,
  ),
  generics_augment: ["def_files/synthetic/generics/augment/augment.d.ts"],
  // Name allocation (HG-6): every collision class, two libraries both named `index`, and a runtime probe;
  // see def_files/synthetic/names/README.md.
  names: [
    ...["members", "params", "heritage", "aliases", "anon"].map((name) => `def_files/synthetic/names/${name}.d.ts`),
    ...["one", "two"].map((name) => `def_files/synthetic/names/libname/${name}/index.d.ts`),
  ],
};

/** `--js-root` per set: three's typings are ES modules; its browser global is THREE. */
export const JS_ROOTS: Record<string, string> = { three: "THREE", exports: "Root", ambient_rooted: "PKG" };
