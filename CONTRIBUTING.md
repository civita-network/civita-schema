# Contribute a generic geometry

Propose new generic Geometry Library definitions through a public pull request to `civita-network/civita-schema:main`. Scientific and figure review, explicit scientific approval, and maintainer merge are required. For general software contributions, see the [CIVITA contribution guidelines](https://github.com/civita-network/civita/blob/main/CONTRIBUTING.md).

## Author and validate the candidate

1. Open the Geometry Library in the [CIVITA Browser](https://civita.network/explore). Select **Geometry Authoring Skill** and **Download Skill ZIP** to obtain the complete package. See the [GitHub skill documentation](https://github.com/civita-network/civita-skills/tree/main/skills/geometry-authoring) for reference.
2. Check both libraries for an existing type. Use the skill to develop and confirm the proposed definition and figure with the bundled authoritative specifications. Record the exact specification commit used, as identified in the package's `SOURCE.md` when you use its bundled revision.
3. Have the skill run the official candidate validators for structure and semantics, including representative admissible and inadmissible parameter combinations. Compile and inspect the figure separately using the shared TikZ style and [figure design standard](geometry_figure_design_standard.json). Record commands, cases, outcomes, and any unperformed checks. See the [library documentation](README.md#candidate-validation-without-figure-files) for the official candidate validation procedure.

## Open a public draft pull request

1. Fork this repository with your GitHub account or use an authorized branch. Start from the current authoritative `main`.
2. Add the reviewed JSON object under its `name` in `geometry_library.json`. Submit the unpacked TikZ source at `figures/geometries/tikz/<name>.tex` and rendered files at `figures/geometries/generated/<name>.svg` and `figures/geometries/generated/<name>.pdf`. Reference the SVG path in the entry and use the shared style from this checkout. The skill's identifier `GLOB-GEO0000` is provisional. Ask a maintainer to assign the final identifier, version, name, and figure paths during review.
3. Open a draft PR to `civita-network/civita-schema:main`. Describe the scientific need, closest existing types, parameters and units, bounds, constraints, conventions, assumptions, and limitations. Include authorized summaries of candidate validation, figure verification, the specification revision, provenance, source versions, permissions, credits, and applicable [licensing terms](LICENSING.md).
4. Keep the skill-generated working ZIP private. Keep private interaction records, original confidential inputs, contact details, and unauthorized material out of public forks, commits, and PRs. Review the unpacked artifacts, public summaries, and diff before publishing them.

## Complete repository validation and review

GitHub Actions runs full repository validation when you open the draft PR and when you push corrections to its branch. The existing checks cover both libraries, repository consistency, figure files, identifier and versioning requirements, and regression tests. GitHub may require a maintainer to authorize a workflow run for a fork contributor. You can open a draft PR without installing Node.js or executing the full checks locally.

Local full repository checks are optional and encouraged if you have a suitable development environment. Use Node.js 24 LTS and complete authoritative Git history. If your clone's `origin` points to your fork, use a separate validation checkout whose `origin/main` is the authoritative CIVITA branch. Run these commands from the repository root.

```sh
npm ci
npm run validate:geometry
npm run test:geometry
```

Address validation failures and respond to reviewers on the same PR branch. Before acceptance, bring the PR branch up to date with the authoritative `main` so GitHub Actions checks the combined changes. Recheck the candidate against those current specifications and resolve any incompatibilities introduced since the recorded authoring revision. Update the definition, figures, and verification summary as needed.

Maintainers review scientific validity, provenance, rights, figures, and validation, and resolve the definitive identity. A maintainer records explicit scientific approval or another disposition in the PR. Only a maintainer may merge, after the required automated checks pass and scientific approval is recorded. Passing CI establishes technical validation only.
