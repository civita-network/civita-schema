# Contribute a generic geometry

Propose new generic Geometry Library definitions through a public pull request to `civita-network/civita-schema:main`. Scientific and figure review, explicit scientific approval, and maintainer merge are required. For general software contributions, see the [CIVITA contribution guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).

1. Use a GitHub account to fork this repository, or use an authorized branch. Start from current `main`. Check both libraries for an existing type, then confirm the complete proposed definition and figure using the [Geometry Authoring Skill](https://github.com/civita-network/civita-skills/tree/main/skills/geometry-authoring). Follow the [library documentation](README.md) for the scientific definitions and validation requirements.
2. Validate the standalone `geometry.json` using the [official candidate command](README.md#candidate-validation-without-figure-files). Record the specification commit, commands, representative admissible and inadmissible cases, outcomes, and any unperformed checks. Compile and inspect the TikZ figure using the shared style and [figure design standard](geometry_figure_design_standard.json).
3. Add the reviewed JSON object under its `name` in `geometry_library.json`. Place its unpacked TikZ source at `figures/geometries/tikz/<name>.tex` and rendered outputs at `figures/geometries/generated/<name>.svg` and `figures/geometries/generated/<name>.pdf`. The figure path in the entry must reference the SVG. Use the existing shared style from this checkout. The skill's identifier `GLOB-GEO0000` is provisional. Ask a maintainer to assign the final identifier, version, name, and figure paths during review. Resolve any conflicts against current `main` before merge.
4. Open a draft pull request from your branch to this repository's `main`. Explain the scientific need, closest existing types, parameter definitions and units, bounds, constraints, conventions, assumptions, representative cases, and figure checks. Summarize provenance, permissions, required credits, source versions, and applicable terms from [repository licensing](LICENSING.md). GitHub displays the branch, diffs, discussion, and commit attribution publicly. Keep the working ZIP, transcripts, private inputs, contact details, and unauthorized third-party material out of the branch and PR. Share only material cleared for public review and distribution.
5. Run the full checks from the repository root with Node.js 24 LTS. Use complete upstream Git history for baseline validation. If your clone's `origin` points to your fork, use a separate validation checkout whose `origin/main` is the authoritative CIVITA branch. Document failures or limitations in the PR.

   ```sh
   npm ci
   npm run validate:geometry
   npm run test:geometry
   ```

6. Respond to reviewers in the PR and commit corrections to the same branch. Update figure outputs and rerun affected checks. Maintainers review scientific validity, provenance, rights, figure quality, and validation, and resolve the definitive identity. A maintainer records the approval or other disposition in the PR. Only a maintainer may merge, after explicit scientific approval and passing checks. CI checks do not confer approval, merge, or release a scientific record.
