# CIVITA instructions for Claude Code

At session start, read `civita-project-management/AGENT_DEVELOPMENT_POLICY.md` and follow the current CIVITA Agent Development Policy. Resolve it from the CIVITA workspace root, normally `%USERPROFILE%\Documents\CIVITA` on Windows, or from the latest GitHub revision of the project-management repository. If the policy cannot be located, report the missing reference before editing.

- GitHub `main` is the authoritative development baseline. Local checkouts and remote environments are working copies. Before implementation, fetch the latest `main` and preserve any staged, unstaged, untracked, or otherwise unpublished work.
- Read applicable repository instructions.
- Consult the accepted CIVITA scientific decisions for the task.
- All changes to `main` require a pull request and the required `validate` check under [GitHub ruleset 28751890](https://github.com/civita-network/civita-schema/rules/28751890). Follow the effective GitHub review requirements and the central policy on the project leader’s review exemption (CIVITA-ADR-0014). External scientific contributions require independent review and explicit scientific approval before merge.
- Implement and test approved changes on a feature branch, then push and open a pull request. Integrate the latest `main` before merge, preserve concurrent work, and follow all repository protections.
- Scientific approval, formal release, confidentiality, workbook, and repository-specific workflow requirements, including Overleaf, remain in force. Publication to `main` is not a formal component release; keep the CIVITA-ADR-0004 pre-release versioning conventions.
- Run the relevant tests and report implementation results, test results, published commits, and unresolved blockers.
