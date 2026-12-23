# Orca ⇄ Charm mask contract (pinned)

The facts about Orca that the Charm (`crush`) mask depends on, each with
where it was read, so drift can be re-checked quickly after Orca updates
itself. First read on 2026-11-27 from **production Orca 1.4.278 and
1.4.280** on the operator's Mac; re-checked on 2026-12-22 on **1.4.319** with
Polytoken **0.10.3**. §7 lists what changed and what was not re-read.

Provenance keys:

- **[BUNDLE]** — Orca's own code in the installed app:
  `/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/shared/…`
  (readable CommonJS), and the minified chunks beside it.
- **[LIVE]** — observed in the running Orca through the `orca` CLI, in a
  throwaway workspace of this repo.
- **[PROBE]** — a request sent to the running Orca's local agent-hook
  listener with a junk pane key.
- **[SETTINGS]** — the operator's live settings, read without writing
  (§3).
- **[LOCAL]** — run on this machine, outside Orca.

---

## 1. The Charm agent in Orca

| Fact | Value | Source |
|---|---|---|
| Agent id | `crush` | **[BUNDLE]** `agent-launch/catalog/tui-agent-config.js` |
| Name shown | `Charm` | **[BUNDLE]** `agent-launch/catalog/tui-agent-display-names.js`; **[LIVE]** `orca agent installed` |
| Icon | Charm's own (bundled `crush-*.png`; favicon domain `charm.sh`) | **[BUNDLE]** `agent-status/presentation/agent-type-icon-agent.js`, `tui-agent-favicon-domains.js` |
| Default command | `crush` (`detectCmd`; no `launchCmd`) | **[BUNDLE]** `resolveTuiAgentConfig` |
| Command override | `settings.agentCmdOverrides.crush` replaces the default command; the agent's arguments are appended to it | **[BUNDLE]** `agent-launch/startup/tui-agent-launch-command.js` (`resolveAgentLaunchCommand`) |
| "Installed" check | the default command on PATH, **or** the override command when one is set | **[BUNDLE]** main chunk `installed-agent-detection-*.js`; **[LIVE]** `orca agent installed` lists Charm with the override set |
| Flag Orca adds | `--yolo`, when the agent's permission resolves to full access (`settings.agentPermissionDefault`, per-agent `agentPermissionOverrides`) | **[BUNDLE]** `agent-launch/permissions/tui-agent-permissions.js`, `agent-launch/choices/tui-agent-launch-defaults.js`; **[LIVE]** §6 |
| Expected process name | `crush` (`expectedProcess` defaults to `detectCmd`; an override does not change it) | **[BUNDLE]** `resolveTuiAgentConfig`, `tui-agent-startup.js` |
| Prompt delivery | `promptInjectionMode: 'stdin-after-start'`: the prompt is never on argv; Orca types it into the TUI after start | **[BUNDLE]** `tui-agent-config.js`, `agent-launch/startup/tui-agent-startup.js` (`followupPrompt`) |

## 2. Why the process must be named `crush`

- Before it pastes a prompt into an agent terminal, Orca polls the
  terminal's foreground process (up to 30 times, 150 ms apart) and goes on
  only when `isAgentForegroundProcess(name, agent)` holds, or the process is
  a `node`/`python` wrapper with children. For Charm that means the name
  must equal `crush` (or start with `crush.`). On timeout the prompt is
  dropped ("Your automation prompt wasn't sent"). **[BUNDLE]**
  `agent-status/process/agent-process-recognition.js`
  (`isExpectedAgentProcess`, `isAgentForegroundProcess`) and the renderer
  chunk `worktree-activation-*.js` (the readiness loop).
- `orca orchestration dispatch --inject` refuses a terminal with
  `no_agent_detected` unless a recognised agent runs there; a hook-less
  agent like Charm is recognised by that same process name. **[BUNDLE]**
  `orchestration/orchestration-dispatch-refusal-contract.js`, and
  `isTerminalRunningAgent` in the main bundle.
- Seen live with the same Polytoken session started two ways in one Orca
  terminal, then sent a prompt with `orca terminal send --text … --enter`
  **[LIVE]**:

  | Started as | Process name | Orca's send result |
  |---|---|---|
  | `polytoken new` | `polytoken` | `submit: null` — typed as raw input, not treated as an agent prompt |
  | `crush --yolo` (this repo's launcher) | `crush` | `submit: { pastedAt, enteredAt }` — pasted and submitted as an agent prompt; Polytoken showed it and began the turn |

- What macOS reports as the process name (`p_comm`, the value node-pty
  reads; `ps -o ucomm`) **[LOCAL]**, tested with a binary started through
  each kind of indirection named `crush`:

  | Started through | Process name |
  |---|---|
  | symlink `crush` → binary | the binary's own name |
  | `#!/bin/sh` script named `crush` (even without `exec`) | `bash` |
  | hard link named `crush` | `crush` |
  | copy named `crush` | `crush` |

  Hence the hard-linked (or copied) alias.
- Polytoken 0.9.11 under a hard link named `crush` **[LOCAL]**:
  `--version` answers normally; `new` starts a session whose daemon also
  runs from the alias (so it shows as `crush`, with `polytoken daemon …` as
  its arguments); `polytoken sessions` lists it and `polytoken reap` sees
  it.

## 3. Where Orca keeps its settings

- Live settings are in SQLite:
  `~/Library/Application Support/orca/profiles/local-default/profile-state.db`,
  table `profile_state_documents`, row `domain = 'settings'`, a JSON
  payload. Read it with `sqlite3 -readonly`; never write it.
- `profiles/local-default/orca-data.json` beside it is a **stale export**
  (last written 2026-10-25 on this machine). An earlier version of this
  document read Charm's settings from it and was wrong about the current
  values.
- Keys that matter for Charm: `agentCmdOverrides.crush` (the command),
  `agentDefaultArgs.crush` (the arguments), `agentPermissionDefault` and
  `agentPermissionOverrides.crush` (whether `--yolo` is added),
  `disabledTuiAgents` (whether Charm is offered).
- The picker in the app works from a cached scan of installed agents that
  the window refreshes on its own schedule; `orca agent installed` asks the
  host directly. **[BUNDLE]** renderer `store-*.js`
  (`detectedAgentIds`, `refreshAgents`), main `preflight:detectAgents` /
  `preflight:refreshAgents`.

## 4. Status and resume

- Orca's agent-hook listener has no route for Charm: `POST /hook/crush`
  returns **404**, as do `/hook/charm` and `/hook/polytoken`;
  `/hook/pi` and `/hook/claude` return 204. **[PROBE]** 2026-11-27. Orca
  installs no hook script for Charm either (`~/.orca/agent-hooks/` has
  none).
- Charm has no title table and no identity rest signal in the bundle, so
  Orca's only evidence about a Charm terminal is the process name and
  generic terminal activity. `orca worktree ps` lists no agent for it.
  **[BUNDLE]** `agent-status/title/tui-agent-rest-signal.js`; **[LIVE]**
- Charm is not in the agent list of the host API's session-resume call, and
  nothing in the bundle maps a Charm session id to a resume command. A
  restored or resumed Charm terminal runs Charm's command again.
  **[BUNDLE]**
- The retired Pi masquerade reported status and a resume identity through
  `/hook/pi` in Pi's dialect. That route is keyed by pane but labelled by
  its source, so using it from a Charm terminal would mark the terminal as
  Pi and register `pi --session …` as its resume command. It was dropped
  rather than carried over; `legacy/uninstall-pi-bridge.sh` removes what it
  installed.

## 5. Polytoken surface used

From `polytoken --help` and `polytoken new --help`, 0.9.11 **[LOCAL]**:

- `polytoken new` starts a daemon session and attaches the TUI in the
  current folder. Options include `--prompt`, `--model`, `--facet`,
  `--accept-license-terms`. `--working-dir` is a global option, placed
  before the subcommand.
- `polytoken continue [id]` resumes a session; `polytoken attach [id]`
  reattaches a running one.
- An unknown flag such as `--yolo` is an error: `unexpected argument`.
- There is no orchestrator option on `new`, and the mask passes none.

## 6. Verification log

| What | Date | Orca | Result |
|---|---|---|---|
| Launcher tests (`test/test_crush_shim.sh`) | 2026-11-27 | n/a | 17 pass |
| Legacy uninstaller tests | 2026-11-27 | n/a | 8 pass |
| Charm's command set to `polytoken`, full access: `orca agent launch --agent crush --surface terminal --prompt …` | 2026-11-27 | 1.4.280 | ❌ Orca ran `polytoken '--yolo'`; Polytoken exited with `unexpected argument '--yolo'`; prompt `not-delivered` |
| `polytoken new` typed in an Orca terminal, then a prompt sent through Orca | 2026-11-27 | 1.4.280 | ❌ process `polytoken`; Orca sees no agent (`submit: null`) |
| `crush --yolo` (the launcher) in the same terminal, then a prompt sent through Orca | 2026-11-27 | 1.4.280 | ✅ process `crush`; alias hard-linked; prompt pasted and submitted; Polytoken showed the prompt and started the turn. The model reply did not arrive: Polytoken's own provider is set to `http://localhost:3456` and nothing was listening there (connection refused), which is outside this repo |
| Launch from Orca with the launcher as Charm's command (`agentCmdOverrides.crush` = full path of `bin/crush`, Charm permission `own`): `orca agent launch --agent crush` with a prompt, run twice by the coordinator | 2026-11-27 | 1.4.280 | ✅ started `~/.local/share/polytoken-orca/crush new`; Orca submitted the prompt; Polytoken (default model `zai/glm-5.4`) replied in 3.75 s. The since-removed plugin (0.1.0) was still installed and rewrote the command to the alias itself, so `bin/crush` was not the code that ran |
| The same launch with no plugin installed, so `bin/crush` itself runs | — | — | **not yet run**. Its parts are covered above: the launcher started by hand in an Orca terminal, and the process-name rule that decides prompt delivery |
| The same launch with no plugin installed, so `bin/crush` itself runs: `orca agent launch --agent crush --surface terminal --prompt …` | 2026-12-22 | 1.4.319 | ✅ prompt submitted and answered, about 5 s in all, also with the alias deleted beforehand |
| First such launch of the day, alias still from 0.9.11 | 2026-12-22 | 1.4.319 | ❌ session opened, prompt lost, though Orca reported `handed-to-terminal`. Polytoken's log shows 11 s between process start and TUI. `update_check.json` was rewritten in that window, so the update check is the probable cause; not proven |
| Launches with an 11 s delay added before the TUI: as the shell, as a silent process named `crush`, and as one that prints a line first | 2026-12-22 | 1.4.319 | ✅ all three delivered the prompt, so a delay alone does not lose it |
| `polytoken new` started under its own name, then a prompt sent through Orca | 2026-12-22 | 1.4.319 | ❌ status row appears (`agentType: polytoken`), but the send result has no `submit` receipt: typed as raw input. The alias is still needed |
| Plugin tests, `orca plugin validate .` | 2026-12-22 | 1.4.319 | 4 pass; valid. The plugin was **not** installed or run inside Orca |
| MiMo Code (`mimo-code`) with command `polytoken new`, opened as CLI: `orca agent launch --agent mimo-code --prompt …` | 2026-12-22 | 1.4.319 | ✅ ran `polytoken new --prompt '…'` under its own name, no alias; answered |
| `orca orchestration worker-start --agent mimo-code`, same settings | 2026-12-22 | 1.4.319 | ✅ 3 of 3 workers got the brief, did the task and reported `worker_done`. One asked a question with `ask` and used the reply; one received a message sent while it was working |
| `orca orchestration worker-start --agent crush` with the launcher | 2026-12-22 | 1.4.319 | ✅ 1 of 1: got the brief, did the task, reported `worker_done` |
| `orca orchestration send --to dispatch:<id>` to a MiMo worker that had already reported | 2026-12-22 | 1.4.319 | ✅ the task was done, but in a new terminal (`delivery: started_fresh`), so without the first worker's conversation. Not compared with Charm |
| `orca orchestration dispatch --inject` into a running MiMo terminal (process `polytoken`) | 2026-12-22 | 1.4.319 | ❌ refused 9 of 9 times, `no_agent_detected` |
| `orca orchestration dispatch --inject` into a running Charm terminal (process `crush`) | 2026-12-22 | 1.4.319 | ✅ accepted 2 of 3 times, and both tasks were completed. The first try, about 25 s after launch, was refused with `no_agent_detected`; a retry on the same terminal worked. Cause not found |

## 7. Changes in Orca 1.4.319 and Polytoken 0.10.3

- **Status now works.** Orca reads the Program Status Protocol (OSC 7501,
  `shared/program-status/protocol.js` **[BUNDLE]**), and Polytoken's TUI emits
  it: `state=idle|working|done:app=polytoken` **[LOCAL]**. `orca worktree ps`
  lists the terminal with `agentType: polytoken` **[LIVE]**. This replaces the
  §4 statement that Orca has only the process name to go on. There is still
  no `/hook/crush` route **[BUNDLE]**.
- **Launch prompt timing.** For an agent without its own readiness marker,
  Orca waits for bracketed paste to be enabled and then 1.5 s without output;
  after 8 s it falls back to a general idle check, within 60 s overall. It
  then checks that the agent is in the foreground and pastes **[BUNDLE]**.
  This replaces the 30 × 150 ms poll of §2 for launches.
- **Unchanged:** agent id, display name, `detectCmd`, `--yolo`,
  `stdin-after-start` **[BUNDLE]**; `agentCmdOverrides.crush` and where
  settings are kept **[SETTINGS]**; Polytoken still rejects `--yolo`, and
  still has `new`, `continue` and `attach` **[LOCAL]**.
- **Moved:** `agent-process-recognition.js` and `tui-agent-launch-command.js`
  are no longer separate files; that code is in
  `out/main/chunks/packed-backend-*.js` inside `app.asar`.
- **Plugins cannot define agents.** `contributes.agentHarnesses` is reserved
  and must be empty (`shared/plugins/contributions/plugin-contribution-points.js`
  **[BUNDLE]**).
- **MiMo Code works without the alias.** Orca passes its launch prompt as
  `--prompt` and adds no `--yolo`, so its command can be `polytoken new`
  **[BUNDLE]** **[LIVE]**. It must be set to open as CLI; its default is
  chat. The limit is `dispatch --inject`, which needs a process name or
  title Orca recognizes; `polytoken` is neither (§6).
- **Not re-read:** the picker cache (§3) and session resume (§4).
