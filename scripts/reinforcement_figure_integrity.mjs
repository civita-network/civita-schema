// Content-addressed source revisions keep the record valid across Git merges.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = "libraries/reinforcements";
const manifest = dir + "/figures/integrity.json";
const read = path => readFileSync(resolve(root, path));
const digest = data => createHash("sha256").update(data).digest("hex");

export function fingerprints(readFile = read) {
  const catalog = JSON.parse(readFile(dir + "/reinforcement_library.json"));
  const figures = Object.values(catalog.reinforcements).flatMap(entry =>
    Object.values(entry.reference_system.figures));
  const result = {};
  for (const figure of figures) {
    const name = basename(figure.source_path, ".tex");
    if (Object.hasOwn(result, name)) throw Error("Duplicate figure " + name);
    const sources = new Set([figure.source_path, ...figure.supporting_sources,
      dir + "/figures/tikz/civita_geometry_style.tex", "tests/fixtures/" + name + ".json"]);
    // Normalize checkout line endings for text inputs only. Published files
    // are hashed byte-for-byte, with Git conversion disabled by .gitattributes.
    const inputs = [...sources].sort().map(path =>
      [path, digest(readFile(path).toString("utf8").replaceAll("\r\n", "\n"))]);
    result[name] = {
      source_sha256: digest(JSON.stringify(inputs)),
      pdf_sha256: digest(readFile(figure.pdf_path)),
      svg_sha256: digest(readFile(figure.path)),
    };
  }
  return result;
}

export function verifyFigures(readFile = read) {
  const expected = JSON.parse(readFile(manifest));
  const actual = fingerprints(readFile);
  const stale = [];
  for (const name of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (!expected[name] || !actual[name]) stale.push(name);
    else for (const field of Object.keys(actual[name])) {
      if (expected[name][field] !== actual[name][field]) stale.push(name + "/" + field);
    }
  }
  if (stale.length) throw Error("Review reinforcement figure integrity: " + stale.join(", "));
  return Object.keys(actual).length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, ...names] = process.argv.slice(2);
  if (!action) console.log("Verified PDF, SVG and sources for " + verifyFigures() + " figures.");
  else {
    if (action !== "--record" || !names.length) throw Error("Expected --record NAME [NAME ...]");
    const records = JSON.parse(read(manifest));
    const actual = fingerprints();
    for (const name of names) {
      if (!Object.hasOwn(actual, name)) throw Error("Unknown figure " + name);
      records[name] = actual[name];
    }
    writeFileSync(resolve(root, manifest), JSON.stringify(records, null, 2) + "\n");
  }
}
