# EvoModel Workspace Rules

## Keep Patch Notes Up to Date on Every Commit

- Whenever you prepare or create a new git commit in this repository, update [PATCH_NOTES.md](PATCH_NOTES.md) **before** committing and include `PATCH_NOTES.md` in the commit.
- Follow the existing format in `PATCH_NOTES.md`:
  - Add new entries at the **top** (newest first), either under the current unreleased/latest version section (if part of the same day's milestone) or as a new `## v0.X — <Short Theme> (<Date>)` section for a distinct feature milestone.
  - Record the commit hash (or update the section header once committed if amending is not appropriate—prefer summarizing the main features and dot points directly in the commit itself).
  - Organize each entry with **Main Features** subheadings and concise **dot points** describing user-facing changes, physics/audio/visual upgrades, and notable bug fixes.
