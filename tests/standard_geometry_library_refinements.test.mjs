// Automated tests for decisions GEO-28 to GEO-33 of the CIVITA Standardized
// Geometry Library: Git release-baseline immutability, the draft_preview
// context, deprecation records, source locators, unit conversion checks, and
// identifier and designation conventions.
// Run from the civita-schema root:
//   npm ci
//   npm run test:geometry
//
// All standardized geometry entries are synthetic and describe no real
// standard. Temporary Git repositories are created in the system temporary
// directory and removed afterwards.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REPOSITORY_ROOT,
  readJson,
  loadAjv,
  compileStandardGeometryLibrarySchema,
  validateStandardGeometryLibraryStructure,
  validateStandardGeometryLibrarySemantics,
  compareWithReleaseBaseline,
  validateStandardGeometryAllocations,
  readReleaseBaseline,
  validateGeometryRecordSemantics,
  resolveStandardGeometry,
  checkOriginalDimensionConversion,
  normalizeDesignation,
  ORIGINAL_UNIT_CONVERSIONS,
  IDENTIFIER_RANGES,
  VALIDATION_CONTEXTS,
} from "../scripts/geometry_library_validation.mjs";

const LIBRARY = readJson("libraries/geometry/geometry_library.json");
const STANDARD_LIBRARY = readJson("libraries/geometry/standard_geometry_library.json");
const SYNTHETIC = readJson("tests/fixtures/synthetic_standard_geometry_library.json");
const SYNTHETIC_RANGE = { identifierRange: "synthetic_test" };
const { NEW_SUBMISSION, HISTORICAL_DATASET, DRAFT_PREVIEW } = VALIDATION_CONTEXTS;

const ajvBundle = await loadAjv({});
assert.equal(ajvBundle.unavailable, undefined, ajvBundle.unavailable);
const compiled = compileStandardGeometryLibrarySchema(ajvBundle);
const structural = (v) => validateStandardGeometryLibraryStructure(compiled, v);
const semantic = (v, options = SYNTHETIC_RANGE) => validateStandardGeometryLibrarySemantics(v, LIBRARY, options);
const semanticCodes = (v, options) => semantic(v, options).errors.map((e) => e.code);
const codes = (result) => result.errors.map((e) => e.code);
const synthetic = () => structuredClone(SYNTHETIC);
const entryOf = (v, id) => v.entries.find((e) => e.standard_geometry_id === id);
const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === "object" && deepFreeze(v)); return Object.freeze(o); };

/** The synthetic library as it was before GLOB-SGEO9005 was deprecated. */
function baselineBeforeDeprecation() {
  const v = synthetic();
  entryOf(v, "GLOB-SGEO9005").status = "released";
  v.deprecations = [];
  return v;
}

// ---------------------------------------------------------------------------
// GEO-28: mandatory immutability against a Git release baseline
// ---------------------------------------------------------------------------

describe("GEO-28: comparison with the release baseline", () => {
  const BASELINE = baselineBeforeDeprecation();
  const compareCodes = (mutate, baseline = BASELINE) => {
    const v = synthetic(); mutate(v);
    return compareWithReleaseBaseline(v, baseline).errors.map((e) => e.code);
  };

  test("an unchanged library with a controlled released -> deprecated transition passes", () => {
    const result = compareWithReleaseBaseline(SYNTHETIC, BASELINE);
    assert.deepEqual(result.errors, []);
    assert.equal(result.baseline_released, 5);
    assert.deepEqual(result.newly_deprecated, ["GLOB-SGEO9005"]);
    assert.deepEqual(result.newly_released, []);
  });
  test("deprecation preserves every scientific property of the definition", () => {
    const before = entryOf(BASELINE, "GLOB-SGEO9005");
    const after = entryOf(SYNTHETIC, "GLOB-SGEO9005");
    assert.deepEqual({ ...after, status: "released" }, before);
  });
  test("an absent baseline protects zero definitions and reports releases", () => {
    const result = compareWithReleaseBaseline(baselineBeforeDeprecation(), null);
    assert.deepEqual(result.errors, []);
    assert.equal(result.baseline_released, 0);
    assert.deepEqual(result.newly_released, ["GLOB-SGEO9001", "GLOB-SGEO9002", "GLOB-SGEO9003", "GLOB-SGEO9004", "GLOB-SGEO9005"]);
  });
  test("unauthorized modification of a nominal value", () => {
    assert.deepEqual(compareCodes((v) => { entryOf(v, "GLOB-SGEO9001").nominal_parameters.diameter = 152.5; }), ["released_entry_modified"]);
  });
  test("unauthorized modification of scientific metadata", () => {
    for (const mutate of [
      (v) => { entryOf(v, "GLOB-SGEO9001").edition = "2002"; },
      (v) => { entryOf(v, "GLOB-SGEO9001").authoritative_reference.locator = "Table 9"; },
      (v) => { entryOf(v, "GLOB-SGEO9001").original_dimensions[0].original_value = "6.0"; },
      (v) => { entryOf(v, "GLOB-SGEO9001").original_dimensions[0].source_locator = "Table 1"; },
      (v) => { entryOf(v, "GLOB-SGEO9002").approximations = ["Chamfers omitted."]; },
      (v) => { entryOf(v, "GLOB-SGEO9005").geometry_type_version = "1.0.1"; },
    ]) assert.deepEqual(compareCodes(mutate), ["released_entry_modified"]);
  });
  test("deletion of a released definition", () => {
    assert.deepEqual(compareCodes((v) => { v.entries = v.entries.filter((e) => e.standard_geometry_id !== "GLOB-SGEO9002"); }), ["released_entry_removed"]);
  });
  test("replacement of a released definition by another definition under the same identifier", () => {
    assert.deepEqual(compareCodes((v) => {
      const i = v.entries.findIndex((e) => e.standard_geometry_id === "GLOB-SGEO9001");
      v.entries[i] = { ...structuredClone(entryOf(v, "GLOB-SGEO9004")), standard_geometry_id: "GLOB-SGEO9001" };
    }), ["released_entry_modified"]);
  });
  test("identifier reassignment of a released definition", () => {
    assert.deepEqual(compareCodes((v) => { entryOf(v, "GLOB-SGEO9002").standard_geometry_id = "GLOB-SGEO9008"; }), ["released_entry_removed"]);
  });
  test("released -> draft and deprecated -> released are rejected", () => {
    assert.deepEqual(compareCodes((v) => { entryOf(v, "GLOB-SGEO9001").status = "draft"; }), ["released_entry_status"]);
    assert.deepEqual(compareCodes((v) => { entryOf(v, "GLOB-SGEO9005").status = "released"; }, synthetic()), ["released_entry_status"]);
  });
  test("a deprecated entry that was never released is rejected", () => {
    assert.deepEqual(compareCodes((v) => { entryOf(v, "GLOB-SGEO9006").status = "deprecated"; }), ["deprecation_without_release"]);
  });
  test("a new release is reported for review, not rejected", () => {
    const v = synthetic(); entryOf(v, "GLOB-SGEO9006").status = "released";
    const result = compareWithReleaseBaseline(v, BASELINE);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.newly_released, ["GLOB-SGEO9006"]);
  });
  test("draft entries are not protected", () => {
    assert.deepEqual(compareCodes((v) => { entryOf(v, "GLOB-SGEO9006").nominal_parameters.thickness = 312.4; }), []);
  });
  test("deprecation records are administrative and do not affect the comparison", () => {
    assert.deepEqual(compareCodes((v) => { v.deprecations[0].reason = "Reworded reason."; }, synthetic()), []);
  });
});

describe("GEO-28: release baseline read from Git history", () => {
  const git = (cwd, ...args) => {
    const r = spawnSync("git", ["-C", cwd, "-c", "user.name=CIVITA test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  function temporaryRepository(t) {
    const dir = mkdtempSync(path.join(tmpdir(), "civita-release-baseline-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    git(dir, "init", "--quiet");
    writeFileSync(path.join(dir, "README.md"), "synthetic test repository\n");
    git(dir, "add", "README.md");
    git(dir, "commit", "--quiet", "-m", "initial");
    return dir;
  }
  const FILE = "standard_geometry_library.json";

  test("a revision without the library file yields an absent baseline", (t) => {
    const dir = temporaryRepository(t);
    const baseline = readReleaseBaseline({ ref: "HEAD", root: dir, file: FILE });
    assert.equal(baseline.status, "absent");
    assert.match(baseline.commit, /^[0-9a-f]{40}$/);
  });
  test("an unresolvable revision is unavailable", (t) => {
    const dir = temporaryRepository(t);
    assert.equal(readReleaseBaseline({ ref: "no-such-revision", root: dir, file: FILE }).status, "unavailable");
    assert.equal(readReleaseBaseline({ ref: "", root: dir, file: FILE }).status, "unavailable");
    assert.equal(readReleaseBaseline({ ref: "--all", root: dir, file: FILE }).status, "unavailable");
  });
  test("a directory outside Git is unavailable", (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "civita-no-git-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    assert.equal(readReleaseBaseline({ ref: "HEAD", root: dir, file: FILE }).status, "unavailable");
  });
  test("a committed baseline protects released definitions against working-copy edits", (t) => {
    const dir = temporaryRepository(t);
    writeFileSync(path.join(dir, FILE), JSON.stringify(baselineBeforeDeprecation(), null, 2));
    git(dir, "add", FILE);
    git(dir, "commit", "--quiet", "-m", "release synthetic entries");
    // The working copy is edited after the commit, together with any snapshot it might carry.
    const working = synthetic(); entryOf(working, "GLOB-SGEO9001").nominal_parameters.diameter = 150;
    writeFileSync(path.join(dir, FILE), JSON.stringify(working, null, 2));
    const baseline = readReleaseBaseline({ ref: "HEAD", root: dir, file: FILE });
    assert.equal(baseline.status, "found");
    assert.deepEqual(compareWithReleaseBaseline(working, baseline.library).errors.map((e) => e.code), ["released_entry_modified"]);
    assert.deepEqual(compareWithReleaseBaseline(SYNTHETIC, baseline.library).errors, []);
  });

  function commitLibrary(dir, library) {
    writeFileSync(path.join(dir, FILE), JSON.stringify(library));
    git(dir, "add", FILE);
    git(dir, "commit", "--quiet", "-m", "update synthetic library test history");
  }

  test("the default baseline preserves released entries and allocations through relocation", (t) => {
    const dir = temporaryRepository(t);
    const released = productionEntry(1, "released");
    commitLibrary(dir, catalog(released, productionEntry(2)));
    commitLibrary(dir, catalog(released));
    const legacy = readReleaseBaseline({ ref: "HEAD", root: dir });
    assert.equal(legacy.status, "found");

    const directory = "libraries/geometry";
    const relocated = directory + "/" + FILE;
    mkdirSync(path.join(dir, directory), { recursive: true });
    git(dir, "mv", FILE, relocated);
    git(dir, "commit", "--quiet", "-m", "relocate the library");
    const migrated = readReleaseBaseline({ ref: "HEAD", root: dir });
    assert.equal(migrated.status, "found");
    assert.deepEqual(migrated.library, legacy.library);
    assert.deepEqual(migrated.allocatedIds, ["GLOB-SGEO0001", "GLOB-SGEO0002"]);

    writeFileSync(path.join(dir, relocated), JSON.stringify(catalog({ ...released, designation: "mutated" })));
    git(dir, "add", relocated);
    git(dir, "commit", "--quiet", "-m", "edit the released entry");
    assert.match(readReleaseBaseline({ ref: "HEAD", root: dir }).reason, /differs from its released definition/);

    git(dir, "rm", relocated);
    git(dir, "commit", "--quiet", "-m", "remove the library");
    assert.equal(readReleaseBaseline({ ref: "HEAD", root: dir }).status, "unavailable");
  });

  const productionEntry = (n, status = "draft") => ({
    ...structuredClone(SYNTHETIC.entries[0]),
    standard_geometry_id: `GLOB-SGEO${String(n).padStart(4, "0")}`,
    status,
  });
  const catalog = (...entries) => ({ ...STANDARD_LIBRARY, entries });

  test("allocation starts at 0001 and accepts new sequential IDs regardless of record order", (t) => {
    const dir = temporaryRepository(t);
    const baseline = readReleaseBaseline({ ref: "HEAD", root: dir });
    const check = (candidate) => codes(validateStandardGeometryAllocations(candidate, baseline));
    assert.deepEqual(check(catalog(productionEntry(42))), ["nonsequential_standard_geometry_id"]);
    assert.deepEqual(check(catalog(productionEntry(2), productionEntry(1))), []);
  });

  test("retired draft IDs stay reserved and gaps in a committed snapshot are accepted", (t) => {
    const dir = temporaryRepository(t);
    const old = productionEntry(1);
    const remaining = productionEntry(3);
    commitLibrary(dir, catalog(old, remaining));
    commitLibrary(dir, catalog(remaining));
    const baseline = readReleaseBaseline({ ref: "HEAD", root: dir });
    assert.equal(baseline.status, "found");
    assert.deepEqual(baseline.allocatedIds, ["GLOB-SGEO0001", "GLOB-SGEO0003"]);
    const check = (...entries) => codes(validateStandardGeometryAllocations(catalog(remaining, ...entries), baseline));
    assert.deepEqual(check(), []);
    assert.deepEqual(check(productionEntry(4)), []);
    assert.deepEqual(check(productionEntry(1)), ["reserved_standard_geometry_id"]);
    assert.deepEqual(check(productionEntry(2)), ["nonsequential_standard_geometry_id"]);
    commitLibrary(dir, catalog(old, remaining));
    assert.match(readReleaseBaseline({ ref: "HEAD", root: dir }).reason, /reuses reserved identifier/);
  });

  test("rejects a pre-library revision and a candidate revision in place of the authoritative ref", (t) => {
    const dir = temporaryRepository(t);
    const initial = git(dir, "rev-parse", "HEAD");
    commitLibrary(dir, catalog(productionEntry(1, "released")));
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    commitLibrary(dir, catalog(productionEntry(1, "released"), productionEntry(2)));
    for (const ref of [initial, "HEAD"]) {
      const result = readReleaseBaseline({ ref, root: dir, authoritativeRef: "refs/remotes/origin/main" });
      assert.equal(result.status, "unavailable");
      assert.match(result.reason, /does not match the authoritative revision/);
    }
  });

  test("an allocation introduced by a merge is recorded on the authoritative first-parent history", (t) => {
    const dir = temporaryRepository(t);
    const baselineBranch = git(dir, "branch", "--show-current");
    git(dir, "switch", "--quiet", "-c", "synthetic-feature");
    commitLibrary(dir, catalog(productionEntry(1)));
    git(dir, "switch", "--quiet", baselineBranch);
    git(dir, "merge", "--quiet", "--no-ff", "--no-edit", "synthetic-feature");
    const baseline = readReleaseBaseline({ ref: "HEAD", root: dir });
    assert.equal(baseline.status, "found");
    assert.deepEqual(baseline.allocatedIds, ["GLOB-SGEO0001"]);
    assert.deepEqual(codes(validateStandardGeometryAllocations(catalog(productionEntry(1), productionEntry(2)), baseline)), []);
  });

  test("rejects invalid baseline history and detects released changes already committed", (t) => {
    const dir = temporaryRepository(t);
    const released = productionEntry(1, "released");
    commitLibrary(dir, catalog(released));
    commitLibrary(dir, catalog({ ...released, designation: "mutated" }));
    assert.match(readReleaseBaseline({ ref: "HEAD", root: dir }).reason, /differs from its released definition/);
    const invalidRepo = temporaryRepository(t);
    commitLibrary(invalidRepo, { entries: null });
    const invalid = readReleaseBaseline({ ref: "HEAD", root: invalidRepo });
    assert.equal(invalid.status, "unavailable");
    assert.match(invalid.reason, /invalid entries/);
  });
});

describe("GEO-28: command-line immutability stage", () => {
  const script = path.join(REPOSITORY_ROOT, "scripts", "validate_geometry_library.mjs");
  const run = (args, extraEnv = {}) => {
    const env = { ...process.env, ...extraEnv };
    delete env.CIVITA_AJV_DIR;
    if (!("CIVITA_STANDARD_GEOMETRY_BASELINE_REF" in extraEnv)) delete env.CIVITA_STANDARD_GEOMETRY_BASELINE_REF;
    const cli = spawnSync(process.execPath, [script, ...args], { cwd: REPOSITORY_ROOT, encoding: "utf8", env });
    assert.ifError(cli.error);
    return cli;
  };
  test("the standard strict command runs the immutability stage against origin/main", () => {
    const cli = run(["--strict"]);
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    assert.match(cli.stdout, /\[PASSED\] standard-library immutability - against origin\/main \([0-9a-f]{12}\)/);
  });
  test("the authoritative baseline can be asserted by option or environment variable", () => {
    const sha = readReleaseBaseline({ ref: "origin/main" }).commit;
    assert.match(run(["--strict", `--release-baseline=${sha}`]).stdout, /\[PASSED\] standard-library immutability/);
    assert.match(run(["--strict"], { CIVITA_STANDARD_GEOMETRY_BASELINE_REF: sha }).stdout, /\[PASSED\] standard-library immutability/);
  });
  test("an unresolvable baseline fails with or without strict mode", () => {
    for (const args of [[], ["--strict"]]) {
      const cli = run([...args, "--release-baseline=no-such-revision"]);
      assert.equal(cli.status, 1, cli.stdout + cli.stderr);
      assert.match(cli.stdout, /\[FAILED\] standard-library immutability - release baseline unavailable/);
    }
  });
  test("a resolvable older revision cannot bypass the authoritative production baseline", () => {
    const cli = run(["--release-baseline=origin/main^"]);
    assert.equal(cli.status, 1, cli.stdout + cli.stderr);
    assert.match(cli.stdout, /does not match the authoritative revision/);
  });
  test("the production file cannot opt out of the baseline check as a synthetic fixture", () => {
    const cli = run(["--synthetic-test-fixture"]);
    assert.equal(cli.status, 1, cli.stdout + cli.stderr);
    assert.match(cli.stdout, /requires a separate synthetic library file/);
  });
  test("synthetic fixtures are validated in their reserved range without an immutability stage", () => {
    const fixture = path.join("tests", "fixtures", "synthetic_standard_geometry_library.json");
    const ok = run(["--strict", "--synthetic-test-fixture", `--standard-geometry-library=${fixture}`]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    const production = run(["--strict", `--standard-geometry-library=${fixture}`]);
    assert.equal(production.status, 1);
    assert.match(production.stdout, /outside the production range/);
  });
});

describe("geometry audit provenance regressions", () => {
  test("a numeric nominal dimension needs a source row even when another dimension has provenance", () => {
    const v = synthetic();
    const entry = entryOf(v, "GLOB-SGEO9006");
    entry.original_dimensions.pop();
    assert.deepEqual(semanticCodes(v), ["missing_original_dimension"]);
    delete entry.original_dimensions;
    assert.deepEqual(semanticCodes(v), ["missing_original_dimension", "missing_original_dimension"]);
  });

  test("a categorical-only nominal mapping needs no numeric source dimensions", () => {
    const v = synthetic();
    const entry = entryOf(v, "GLOB-SGEO9003");
    entry.nominal_parameters = { transition_type: "curved_transition" };
    delete entry.original_dimensions;
    assert.equal(structural(v).valid, true);
    assert.deepEqual(semanticCodes(v), []);
  });

  for (const [name, citation] of [["missing", undefined], ["null", null], ["empty object", {}], ["empty string", { citation: "" }], ["whitespace", { citation: "   " }]]) {
    test(`rejects ${name} authoritative citation in shared structural and semantic checks`, () => {
      const v = synthetic();
      const entry = v.entries[0];
      if (citation === undefined) delete entry.authoritative_reference;
      else entry.authoritative_reference = citation;
      assert.equal(structural(v).valid, false);
      assert.deepEqual(semanticCodes(v), ["missing_authoritative_citation"]);
    });
  }
});

// ---------------------------------------------------------------------------
// GEO-29: draft_preview context
// ---------------------------------------------------------------------------

describe("GEO-29: lifecycle by validation context", () => {
  const RECORDS = {
    draft: { geometry_id: "GEO0006", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9006", geometry_type_id: "GLOB-GEO0001", geometry_type_version: "1.0.0", parameters: { thickness: 312.42, depth: 312.42, length: 1200 } },
    released: { geometry_id: "GEO0002", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9001", geometry_type_id: "GLOB-GEO0003", geometry_type_version: "1.0.0", parameters: { diameter: 152.4, length: 304.8 } },
    deprecated: { geometry_id: "GEO0005", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9005", geometry_type_id: "GLOB-GEO0003", geometry_type_version: "1.0.0", parameters: { diameter: 101.6, length: 203.2 } },
  };
  const EXPECTED = {
    new_submission: { draft: "reject", released: "accept", deprecated: "reject" },
    historical_dataset: { draft: "reject", released: "accept", deprecated: "warn" },
    draft_preview: { draft: "accept", released: "accept", deprecated: "warn" },
  };
  const check = (r, context, standardLibrary = SYNTHETIC) => validateGeometryRecordSemantics(LIBRARY, standardLibrary, r, { context });

  test("three contexts are supported", () => {
    assert.deepEqual(Object.values(VALIDATION_CONTEXTS).sort(), ["draft_preview", "historical_dataset", "new_submission"]);
  });
  for (const [context, row] of Object.entries(EXPECTED)) {
    for (const [status, outcome] of Object.entries(row)) {
      test(`${status} entry in ${context}: ${outcome}`, () => {
        assert.equal(resolveStandardGeometry(SYNTHETIC, RECORDS[status].standard_geometry).status, status);
        const result = check(RECORDS[status], context);
        const expectedError = { draft: "draft_standard_geometry", deprecated: "deprecated_standard_geometry" }[status];
        if (outcome === "reject") {
          assert.equal(result.valid, false);
          assert.deepEqual(codes(result), [expectedError]);
        } else {
          assert.deepEqual(result.errors, []);
          assert.deepEqual(result.warnings.map((w) => w.code), outcome === "warn" ? ["deprecated_standard_geometry"] : []);
        }
        assert.equal(result.context, context);
      });
    }
  }
  for (const context of Object.values(VALIDATION_CONTEXTS)) {
    test(`complete geometric validation applies in ${context}`, () => {
      const draft = RECORDS.draft;
      const lifecycle = context === DRAFT_PREVIEW ? [] : ["draft_standard_geometry"];
      assert.deepEqual(codes(check({ ...draft, parameters: { ...draft.parameters, thickness: 312.4 } }, context)), [...lifecycle, "standard_parameter_mismatch"]);
      assert.deepEqual(codes(check({ ...draft, parameters: { thickness: 312.42, depth: 312.42 } }, context)), [...lifecycle, "missing_required_parameter"]);
      assert.deepEqual(codes(check({ ...draft, parameters: { ...draft.parameters, length: -5 } }, context)), [...lifecycle, "bound_violation"]);
      assert.deepEqual(codes(check({ ...draft, parameters: { ...draft.parameters, flange: 1 } }, context)), [...lifecycle, "unknown_parameter"]);
      assert.deepEqual(codes(check({ ...draft, geometry_type_id: "GLOB-GEO0002", parameters: { length: 100 } }, context)), [...lifecycle, "standard_geometry_type_mismatch", "missing_standard_parameter", "missing_standard_parameter"]);
    });
  }
  test("preview validation never changes entry status or records", () => {
    const v = deepFreeze(synthetic());
    const r = deepFreeze(structuredClone(RECORDS.draft));
    const before = JSON.stringify([v, r]);
    check(r, DRAFT_PREVIEW, v);
    assert.equal(JSON.stringify([v, r]), before);
    assert.equal(resolveStandardGeometry(v, "GLOB-SGEO9006").status, "draft");
  });
  test("an unsupported context is rejected", () => {
    for (const context of ["preview", "publication", "DRAFT_PREVIEW", undefined]) {
      assert.throws(() => check(RECORDS.released, context), TypeError);
    }
  });
});

// ---------------------------------------------------------------------------
// GEO-30: separate deprecation metadata
// ---------------------------------------------------------------------------

describe("GEO-30: deprecation records", () => {
  const withDeprecation = (changes) => { const v = synthetic(); Object.assign(v.deprecations[0], changes); return v; };
  test("the synthetic deprecation record is valid", () => {
    assert.deepEqual(structural(SYNTHETIC).errors, []);
    assert.deepEqual(semantic(SYNTHETIC).errors, []);
  });
  test("the production library has an empty deprecations array", () => assert.deepEqual(STANDARD_LIBRARY.deprecations, []));
  test("a deprecated entry without a record", () => {
    const v = synthetic(); v.deprecations = [];
    assert.deepEqual(semanticCodes(v), ["missing_deprecation_record"]);
  });
  test("a record for an entry that is not deprecated", () => {
    const v = synthetic(); v.deprecations.push({ standard_geometry_id: "GLOB-SGEO9002", effective_date: "2021-01-01", reason: "Synthetic." });
    assert.deepEqual(semanticCodes(v), ["deprecation_status_mismatch"]);
  });
  test("a record for an unknown entry", () => {
    const v = synthetic(); v.deprecations.push({ standard_geometry_id: "GLOB-SGEO9099", effective_date: "2021-01-01", reason: "Synthetic." });
    assert.deepEqual(semanticCodes(v), ["deprecation_unknown_entry"]);
  });
  test("duplicate records", () => {
    const v = synthetic(); v.deprecations.push({ ...v.deprecations[0] });
    assert.deepEqual(semanticCodes(v), ["duplicate_deprecation"]);
  });
  test("invalid effective dates", () => {
    for (const effective_date of ["2020-02-30", "2020/01/15", "15-01-2020", "2020-1-5"]) {
      const v = withDeprecation({ effective_date });
      assert.equal(structural(v).valid, false, effective_date);
      assert.deepEqual(semanticCodes(v), ["deprecation_date"], effective_date);
    }
  });
  test("missing or blank reason", () => {
    const v = synthetic(); delete v.deprecations[0].reason;
    assert.equal(structural(v).valid, false);
    assert.deepEqual(semanticCodes(v), ["deprecation_reason"]);
    assert.deepEqual(semanticCodes(withDeprecation({ reason: "  " })), ["deprecation_reason"]);
  });
  test("replacement must exist", () => {
    assert.deepEqual(semanticCodes(withDeprecation({ replacement_standard_geometry_id: "GLOB-SGEO9099" })), ["deprecation_unknown_replacement"]);
  });
  test("replacement must be released", () => {
    assert.deepEqual(semanticCodes(withDeprecation({ replacement_standard_geometry_id: "GLOB-SGEO9006" })), ["deprecation_replacement_not_released"]);
    const v = synthetic();
    entryOf(v, "GLOB-SGEO9001").status = "deprecated";
    v.deprecations.push({ standard_geometry_id: "GLOB-SGEO9001", effective_date: "2021-01-01", reason: "Synthetic." });
    assert.deepEqual(semanticCodes(v), ["deprecation_replacement_not_released"]);
  });
  test("an entry cannot replace itself", () => {
    assert.deepEqual(semanticCodes(withDeprecation({ replacement_standard_geometry_id: "GLOB-SGEO9005" })), ["deprecation_self_replacement"]);
  });
  test("the replacement is optional", () => {
    const v = synthetic(); delete v.deprecations[0].replacement_standard_geometry_id;
    assert.deepEqual(structural(v).errors, []);
    assert.deepEqual(semanticCodes(v), []);
  });
  test("deprecation records cannot carry scientific definition properties", () => {
    for (const extra of [{ nominal_parameters: { diameter: 100 } }, { status: "released" }, { designation: "X" }, { geometry_type_version: "1.0.0" }]) {
      assert.equal(structural(withDeprecation(extra)).valid, false, JSON.stringify(extra));
    }
  });
  test("the deprecations array is required", () => {
    const v = synthetic(); delete v.deprecations;
    assert.equal(structural(v).valid, false);
  });
  test("historical warnings report the deprecation date, reason, and replacement", () => {
    const r = { geometry_id: "GEO0005", source_id: "SRC0001", standard_geometry: "GLOB-SGEO9005", geometry_type_id: "GLOB-GEO0003", geometry_type_version: "1.0.0", parameters: { diameter: 101.6, length: 203.2 } };
    const [warning] = validateGeometryRecordSemantics(LIBRARY, SYNTHETIC, r, { context: HISTORICAL_DATASET }).warnings;
    assert.equal(warning.replacement, "GLOB-SGEO9001");
    assert.match(warning.message, /effective 2020-01-15/);
    assert.match(validateGeometryRecordSemantics(LIBRARY, SYNTHETIC, r, { context: NEW_SUBMISSION }).errors[0].message, /replacement GLOB-SGEO9001/);
  });
});

// ---------------------------------------------------------------------------
// GEO-31: optional dimension-level source traceability
// ---------------------------------------------------------------------------

describe("GEO-31: source_locator", () => {
  const withLocator = (value) => { const v = synthetic(); entryOf(v, "GLOB-SGEO9006").original_dimensions[1].source_locator = value; return v; };
  test("an optional source_locator is accepted alongside the mandatory authoritative_reference", () => {
    const entry = entryOf(SYNTHETIC, "GLOB-SGEO9006");
    assert.equal(entry.original_dimensions[0].source_locator, "Synthetic Table 2, row 3");
    assert.equal("source_locator" in entry.original_dimensions[1], false);
    assert.equal(typeof entry.authoritative_reference.citation, "string");
    assert.deepEqual(structural(withLocator("Synthetic page 7, Section 2.1")).errors, []);
  });
  test("blank or non-string source_locator is rejected", () => {
    for (const value of ["", "   ", 7, null, ["Table 1"]]) {
      assert.equal(structural(withLocator(value)).valid, false, JSON.stringify(value));
      assert.ok(semanticCodes(withLocator(value)).includes("source_locator"), JSON.stringify(value));
    }
  });
  test("the mandatory authoritative_reference remains required", () => {
    const v = synthetic(); delete entryOf(v, "GLOB-SGEO9006").authoritative_reference;
    assert.equal(structural(v).valid, false);
  });
  test("parameter, original_value, and original_unit remain required", () => {
    for (const field of ["parameter", "original_value", "original_unit"]) {
      const v = synthetic(); delete entryOf(v, "GLOB-SGEO9006").original_dimensions[0][field];
      assert.equal(structural(v).valid, false, field);
    }
  });
  test("a source_locator does not affect the original value or its precision", () => {
    const v = deepFreeze(withLocator("Synthetic Table 2, row 4"));
    semantic(v);
    assert.equal(entryOf(v, "GLOB-SGEO9006").original_dimensions[1].original_value, "12.30");
  });
});

// ---------------------------------------------------------------------------
// GEO-32: unit conversion validation
// ---------------------------------------------------------------------------

describe("GEO-32: unit conversion of original dimensions", () => {
  const convert = (original_value, original_unit, canonical, extra = {}) =>
    checkOriginalDimensionConversion({ parameter: "diameter", original_value, original_unit, ...extra }, canonical, "mm").map((p) => p.code);
  const rounding = (decimal_places) => ({ canonical_rounding: { decimal_places, justification: "Synthetic rounding." } });

  test("documented exact conversion factors", () => {
    assert.deepEqual(Object.fromEntries(Object.entries(ORIGINAL_UNIT_CONVERSIONS).map(([u, c]) => [u, `${c.factor} ${c.canonical_unit}`])),
      { "1": "1 1", mm: "1 mm", cm: "10 mm", m: "1000 mm", in: "25.4 mm", ft: "304.8 mm" });
  });
  test("consistent exact conversions", () => {
    assert.deepEqual(convert("6", "in", 152.4), []);
    assert.deepEqual(convert("12.30", "in", 312.42), []);
    assert.deepEqual(convert("4.00", "in", 101.6), []);
    assert.deepEqual(convert("2", "ft", 609.6), []);
    assert.deepEqual(convert("15.2", "cm", 152), []);
    assert.deepEqual(convert("0.150", "m", 150), []);
    assert.deepEqual(convert("152.40", "mm", 152.4), []);
  });
  test("floating-point representation is handled without a tolerance", () => {
    // 2.3 * 25.4 evaluates to 58.419999999999995 in binary floating point; the exact value is 58.42.
    assert.equal(2.3 * 25.4, 58.419999999999995);
    assert.deepEqual(convert("2.3", "in", 58.42), []);
    assert.deepEqual(convert("2.3", "in", 58.419999999999995), ["conversion_mismatch"]);
    assert.deepEqual(convert("0.1", "ft", 30.48), []);
  });
  test("inconsistent conversions are rejected", () => {
    assert.deepEqual(convert("6", "in", 152.5), ["conversion_mismatch"]);
    assert.deepEqual(convert("6", "in", 152), ["conversion_mismatch"]);
    assert.deepEqual(convert("6", "cm", 152.4), ["conversion_mismatch"]);
  });
  test("undocumented rounding is rejected", () => {
    assert.deepEqual(convert("5.906", "in", 150.01), ["conversion_mismatch"]);
  });
  test("documented rounding to the nearest decimal place is accepted", () => {
    assert.deepEqual(convert("5.906", "in", 150.01, rounding(2)), []); // exact 150.0124
    assert.deepEqual(convert("5.906", "in", 150, rounding(0)), []);
    assert.deepEqual(convert("5.906", "in", 150.012, rounding(3)), []);
    assert.deepEqual(convert("0.5", "in", 12.7, rounding(0)).length, 1); // exact 12.7: see next test
  });
  test("documented rounding inconsistent with the exact value is rejected", () => {
    assert.deepEqual(convert("5.906", "in", 150.02, rounding(2)), ["rounding_inconsistent"]);
    assert.deepEqual(convert("5.906", "in", 150.0124, rounding(2)), ["rounding_not_applied"]);
    assert.deepEqual(convert("5.906", "in", 150.012, rounding(2)), ["rounding_inconsistent"]); // too many places
    assert.deepEqual(convert("5.906", "in", 151, rounding(0)), ["rounding_inconsistent"]); // not nearest
    assert.deepEqual(convert("0.5", "in", 12.7, rounding(0)), ["rounding_not_applied"]);
  });
  test("exact ties lie within half a unit", () => {
    // 0.25 in = 6.35 mm exactly; both 6.3 and 6.4 are within half of 0.1 mm.
    assert.deepEqual(convert("0.25", "in", 6.3, rounding(1)), []);
    assert.deepEqual(convert("0.25", "in", 6.4, rounding(1)), []);
    assert.deepEqual(convert("0.25", "in", 6.2, rounding(1)), ["rounding_inconsistent"]);
  });
  test("unsupported units are rejected", () => {
    for (const unit of ["inch", "inches", "IN", "yd", "mil", "\""]) assert.deepEqual(convert("6", unit, 152.4), ["unsupported_original_unit"], unit);
  });
  test("a unit for a parameter in a different canonical unit is rejected", () => {
    assert.deepEqual(checkOriginalDimensionConversion({ parameter: "x", original_value: "1", original_unit: "in" }, 25.4, "1").map((p) => p.code), ["unsupported_conversion"]);
  });
  test("library validation applies the conversion check", () => {
    assert.deepEqual(semantic(SYNTHETIC).errors, []);
    const v = synthetic(); entryOf(v, "GLOB-SGEO9006").original_dimensions[0].original_value = "12.31";
    assert.deepEqual(semanticCodes(v), ["conversion_mismatch"]);
    const w = synthetic(); entryOf(w, "GLOB-SGEO9007").original_dimensions[0].original_unit = "inch";
    assert.deepEqual(semanticCodes(w), ["unsupported_original_unit"]);
    const x = synthetic(); delete entryOf(x, "GLOB-SGEO9007").original_dimensions[0].canonical_rounding;
    assert.deepEqual(semanticCodes(x), ["conversion_mismatch"]);
  });
  test("canonical_rounding requires decimal_places and a justification", () => {
    for (const bad of [{ decimal_places: 2 }, { justification: "x" }, { decimal_places: -1, justification: "x" }, { decimal_places: 1.5, justification: "x" }, { decimal_places: 2, justification: "x", method: "floor" }]) {
      const v = synthetic(); entryOf(v, "GLOB-SGEO9007").original_dimensions[0].canonical_rounding = bad;
      assert.equal(structural(v).valid, false, JSON.stringify(bad));
    }
  });
  test("original precision and stored values are never changed", () => {
    const v = deepFreeze(synthetic());
    const before = JSON.stringify(v);
    semantic(v);
    structural(v);
    assert.equal(JSON.stringify(v), before);
    assert.equal(entryOf(v, "GLOB-SGEO9006").original_dimensions[0].original_value, "12.30");
    assert.equal(entryOf(v, "GLOB-SGEO9005").original_dimensions[0].original_value, "4.00");
    // "12.3" and "12.30" convert to the same canonical value but remain distinct as written.
    assert.deepEqual(convert("12.3", "in", 312.42), []);
  });
});

// ---------------------------------------------------------------------------
// GEO-33: identifier and metadata conventions
// ---------------------------------------------------------------------------

describe("GEO-33: identifier allocation", () => {
  const withId = (id) => {
    const v = synthetic();
    v.entries = [{ ...structuredClone(entryOf(v, "GLOB-SGEO9001")), standard_geometry_id: id }];
    v.deprecations = [];
    return v;
  };
  test("documented ranges", () => {
    assert.deepEqual(IDENTIFIER_RANGES, { production: { first: 1, last: 8999 }, synthetic_test: { first: 9000, last: 9999 } });
  });
  test("GLOB-SGEO0000 is prohibited in every range", () => {
    assert.equal(structural(withId("GLOB-SGEO0000")).valid, false);
    assert.deepEqual(semanticCodes(withId("GLOB-SGEO0000"), {}), ["id_prohibited"]);
    assert.deepEqual(semanticCodes(withId("GLOB-SGEO0000"), SYNTHETIC_RANGE), ["id_prohibited"]);
  });
  test("production libraries accept GLOB-SGEO0001 to GLOB-SGEO8999", () => {
    for (const id of ["GLOB-SGEO0001", "GLOB-SGEO4321", "GLOB-SGEO8999"]) assert.deepEqual(semanticCodes(withId(id), {}), [], id);
  });
  test("production libraries reject the synthetic test range", () => {
    for (const id of ["GLOB-SGEO9000", "GLOB-SGEO9001", "GLOB-SGEO9999"]) assert.deepEqual(semanticCodes(withId(id), {}), ["id_range"], id);
  });
  test("synthetic fixtures must use the synthetic test range", () => {
    for (const id of ["GLOB-SGEO9000", "GLOB-SGEO9999"]) assert.deepEqual(semanticCodes(withId(id), SYNTHETIC_RANGE), [], id);
    for (const id of ["GLOB-SGEO0001", "GLOB-SGEO8999"]) assert.deepEqual(semanticCodes(withId(id), SYNTHETIC_RANGE), ["id_range"], id);
  });
  test("the production library is checked in the production range by default", () => {
    assert.deepEqual(validateStandardGeometryLibrarySemantics(STANDARD_LIBRARY, LIBRARY).errors, []);
    assert.throws(() => validateStandardGeometryLibrarySemantics(STANDARD_LIBRARY, LIBRARY, { identifierRange: "anything" }), TypeError);
  });
  test("library_name is used consistently", () => {
    for (const v of [STANDARD_LIBRARY, SYNTHETIC]) {
      assert.equal(v.library_name, "standard_geometry_library");
      assert.equal("vocabulary_name" in v, false);
    }
  });
});

describe("GEO-33: placeholder designations", () => {
  const withDesignation = (designation) => {
    const v = synthetic();
    v.entries = [{ ...structuredClone(entryOf(v, "GLOB-SGEO9001")), designation }];
    v.deprecations = [];
    return v;
  };
  for (const designation of ["other", "Other", " OTHER ", "unknown", "Unknown", "unspecified", "Unspecified", "not_applicable",
    "Not applicable", "not-applicable", "NOT APPLICABLE", "N/A", "n.a.", "NA", "none", "Others"]) {
    test(`placeholder ${JSON.stringify(designation)} is rejected`, () => {
      assert.deepEqual(semanticCodes(withDesignation(designation)), ["fallback_designation"]);
    });
  }
  for (const designation of ["Type IV", "BT-54", "W14x90", "SYN-CYL-6IN", "Other Ranges", "Unknown Soldier Pier", "NA-1", "None-Shrink 12"]) {
    test(`legitimate designation ${JSON.stringify(designation)} is preserved`, () => {
      const v = deepFreeze(withDesignation(designation));
      assert.deepEqual(semanticCodes(v), []);
      assert.equal(v.entries[0].designation, designation);
    });
  }
  test("normalization is used only for recognition", () => {
    assert.equal(normalizeDesignation("  Not-Applicable "), "not_applicable");
    assert.equal(normalizeDesignation("N/A"), "n_a");
    assert.equal(normalizeDesignation("Type IV"), "type_iv");
  });
});
