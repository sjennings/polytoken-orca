# AGENTS.md — polytoken-orca

Repo that lets Polytoken stand in for Orca's MiMo Code agent (agent id
`mimo-code`). The stand-in is two Orca settings: command `polytoken new`,
opened as CLI. The repo holds an optional Orca plugin, tests and docs. No Orca
fork.

## Layout

- `orca-plugin.json`, `src/` — the Orca plugin (the repo root is the plugin
  folder): one palette command that opens a session with `polytoken new`.
  TypeScript, loaded by Orca as written.
- `legacy/uninstall-pi-bridge.sh` — removes what the retired Pi masquerade
  installed (seven `orca-pi-bridge-*` hook entries, two scripts, our `pi`
  shim). Transaction contract: validate everything before mutating; stage
  on the destination filesystem; commit `hooks.json` LAST; rollback
  restores prior files byte+mode identical.
- `test/` — plain `sh` suite for the legacy uninstaller.
- `docs/orca-mimo-contract.md` — pinned Orca facts, each with where it was
  read, plus the verification log. Update it whenever Orca behavior is
  re-checked.

## Contracts

- **No `agent.launch.before` hook.** Orca waits on it before every agent's
  launch and skips it for restored sessions. A hook plugin was tried and
  removed for this (`a9d1725`, `46e2659`).
- **Never point a setting at the installed plugin folder.** Its path changes
  with every update.
- **Orca runs `polytoken` directly.** No wrapper, alias or PATH shim. The cost
  is that `dispatch --inject` is refused (contract §2).
- **No orchestrator flag** is ever passed to Polytoken.
- **Tests**: run all before committing — `sh test/test_uninstall_pi_bridge.sh`
  (8 assertions), `orca plugin test .` (2) and `orca plugin validate .`;
  `orca plugin types . && tsc -p .` type-checks the plugin. Failure-injection
  tests PATH-override `mv`/`ln`; keep the script calling plain
  `mv`/`cp`/`rm`/`ln` by name so injection keeps working. Tests run under a
  temporary HOME and must not depend on a real Polytoken.
- **POSIX sh, macOS-first**: scripts run under `/bin/sh` = bash 3.2. No
  `set -u` around possibly-empty `"$@"` expansions (fatal on bash 3.2); no
  bashisms.
- **Orca's settings are the operator's.** Read them (they live in
  `profile-state.db`, contract §3) but never write them; say what to set in
  Settings → Agents instead.
- **Operator config**: `~/.config/polytoken/` (hooks.json, config,
  credentials) is user config. Nothing in this repo edits it except
  `legacy/uninstall-pi-bridge.sh`, which the operator runs, and which may
  remove only the seven managed names; unrelated entries — including other
  `orca-*` names such as the foreign `orca-managed-polytoken-*` family —
  must survive.

## Status

- MiMo Code setup and orchestration tested 2026-12-22 on production Orca
  **1.4.319** with Polytoken **0.10.3**: see `docs/orca-mimo-contract.md` §7.
- The Pi masquerade (tags `v0`/`v1`/`v2`, verified on Orca 1.4.184 and
  1.4.205) is retired. Its files live in git history; only its uninstaller
  remains, under `legacy/`.
