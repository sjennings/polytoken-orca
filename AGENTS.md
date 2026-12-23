# AGENTS.md — polytoken-orca

Repo that lets Polytoken stand in for Orca's Charm agent (agent id `crush`):
one launcher script used as Charm's command, an Orca plugin that ships it,
tests and docs. No Orca fork. MiMo Code (`mimo-code`) can also stand in, with
command `polytoken new` opened as CLI; that is settings only, with no code here.

## Layout

- `bin/crush` — the launcher. Set as Charm's command in Orca's Settings →
  Agents (by full path), or put on PATH as `crush`. It drops the flag Orca
  adds for Charm, keeps the process alias current, and starts Polytoken
  under the name `crush`.
- `orca-plugin.json`, `src/` — the Orca plugin (the repo root is the plugin
  folder): palette commands to open a session and to install the launcher at
  a stable path. TypeScript, loaded by Orca as written.
- `legacy/uninstall-pi-bridge.sh` — removes what the retired Pi masquerade
  installed (seven `orca-pi-bridge-*` hook entries, two scripts, our `pi`
  shim). Transaction contract: validate everything before mutating; stage
  on the destination filesystem; commit `hooks.json` LAST; rollback
  restores prior files byte+mode identical.
- `test/` — plain `sh` suites for the launcher and the legacy uninstaller.
- `docs/orca-crush-contract.md` — pinned Orca facts, each with where it was
  read, plus the verification log. Update it whenever Orca behavior is
  re-checked.

## Contracts

- **All launch rules live in `bin/crush`.** The plugin only runs or copies
  it; do not re-implement flag or alias handling in TypeScript.
- **No `agent.launch.before` hook.** Orca waits on it before every agent's
  launch and skips it for restored sessions. A hook plugin was tried and
  removed for this (`a9d1725`, `46e2659`).
- **Never point a setting at the installed plugin folder.** Its path changes
  with every update; use the launcher copy in
  `~/.local/share/polytoken-orca/launcher/`.

- **The process is named `crush`.** Never start Polytoken for a Charm
  launch as `polytoken`, through a symlink, or through a wrapper that stays
  in front: Orca then sees no agent and never submits the prompt (contract
  §2). Start the hard-linked alias in
  `${XDG_DATA_HOME:-~/.local/share}/polytoken-orca/`.
- **`--yolo`/`-y` are dropped.** Orca adds `--yolo` to Charm launches when
  the agent has full access; Polytoken exits on it.
- **No orchestrator flag** is ever passed to Polytoken.
- **Tests**: run all suites before committing —
  `for t in test/test_*.sh; do sh "$t" || exit 1; done` (17 + 8
  assertions), and for the plugin `orca plugin test .` (4) and
  `orca plugin validate .`; `orca plugin types . && tsc -p .` type-checks
  it. Failure-injection tests PATH-override `mv`/`ln`; keep the
  scripts calling plain `mv`/`cp`/`rm`/`ln` by name so injection keeps
  working. Tests run under a temporary HOME with a recording `polytoken`
  stub and must not depend on a real Polytoken.
- **POSIX sh, macOS-first**: scripts run under `/bin/sh` = bash 3.2. No
  `set -u` around possibly-empty `"$@"` expansions (fatal on bash 3.2); no
  bashisms. (`[ a -ef b ]` in `bin/crush` is the one extension used; bash,
  dash and zsh all have it.)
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

- Charm mask re-checked 2026-12-22 against production Orca **1.4.319** and
  Polytoken **0.10.3**: see `docs/orca-crush-contract.md` §6 for what was
  run live and what was not. MiMo Code and orchestration were tested the same
  day; `dispatch --inject` does not work with MiMo Code.
- The Pi masquerade (tags `v0`/`v1`/`v2`, verified on Orca 1.4.184 and
  1.4.205) is retired. Its files live in git history; only its uninstaller
  remains, under `legacy/`.
