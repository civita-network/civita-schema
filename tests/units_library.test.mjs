// Integrity tests of the CIVITA-wide Units Library (libraries/units/units_types.json),
// established under CIVITA-ADR-0017 (Workstream 08, Task 08.09, UL-T00).
// Run with: node --test tests/units_library.test.mjs
//
// These tests verify the transfer and change control only. They make no scientific
// assertion about any unit identifier.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findDuplicateKeys } from "../scripts/geometry_standards_validation.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const libraryPath = path.join(root, "libraries/units/units_types.json");
const provenancePath = path.join(root, "libraries/units/transfer_provenance.json");
const bytes = readFileSync(libraryPath);
const text = bytes.toString("utf8");
const library = JSON.parse(text);
const provenance = JSON.parse(readFileSync(provenancePath, "utf8"));
const sha256 = createHash("sha256").update(bytes).digest("hex");

test("the library is valid UTF-8 JSON without duplicate keys", () => {
  assert.equal(Buffer.from(text, "utf8").equals(bytes), true);
  assert.deepEqual(findDuplicateKeys(text), []);
});

test("the original top-level structure is preserved", () => {
  assert.deepEqual(Object.keys(library), ["vocabulary_name", "version", "description", "naming_convention", "entries"]);
  assert.equal(library.vocabulary_name, "units");
  assert.equal(library.version, "1.0");
  assert.equal(library.naming_convention, "underscore_separated");
});

test("entries are unique strings and the count matches the provenance record", () => {
  assert.ok(Array.isArray(library.entries));
  assert.ok(library.entries.every((entry) => typeof entry === "string" && entry.length > 0));
  assert.equal(new Set(library.entries).size, library.entries.length);
  assert.equal(library.entries.length, provenance.transfer.entries);
});

test("the transfer record identifies the original Experimental Database resource", () => {
  assert.equal(provenance.authoritative_path, "libraries/units/units_types.json");
  assert.match(provenance.transfer.source_commit, /^[0-9a-f]{40}$/);
  assert.equal(provenance.transfer.source_path, "concrete-experimental-database-vocab/units_types.json");
  assert.equal(provenance.transfer.sha256, "a132c6d71fac98cb696b85910e5931967ee12824b820ce2c97e8a27c555a1a90");
  assert.equal(provenance.transfer.bytes, 3844);
  assert.equal(provenance.transfer.entries, 285);
});

test("the file matches the checksum recorded for its current approved content", () => {
  assert.equal(sha256, provenance.current_sha256,
    "units_types.json changed without an approved Task 08.09 decision updating current_sha256");
  assert.equal(bytes.length, sha256 === provenance.transfer.sha256 ? provenance.transfer.bytes : bytes.length);
});
