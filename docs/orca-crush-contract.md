# Orca ⇄ Charm mask contract (pinned)

The facts about Orca that the Charm (`crush`) mask depends on, each with
where it was read, so drift can be re-checked quickly after Orca updates
itself. All of §1–§3 were read on 2026-11-27 from **production Orca
1.4.278** on the operator's Mac.

Provenance keys:

- **[BUNDLE]** — Orca's own code in the installed app:
  `/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out/shared/…`
  (readable CommonJS), and the minified chunks beside it.
- **[TYPES]** — the plugin typings `orca plugin types <dir>` writes
  (`.orca/types/orca-host/index.d.ts`).
- **[PROBE]** — a request sent to the running Orca's local agent-hook
  listener with a junk pane key.
- **[SETTINGS]** — the operator's
  `~/Library/Application Support/orca/profiles/local-default/orca-data.json`.
- **[LOCAL]** — run on this machine, outside Orca.

---

## 1. The Charm agent in Orca

| Fact | Value | Source |
|---|---|---|
| Agent id | `crush` | **[BUNDLE]** `agent-launch/catalog/tui-agent-config.js` |
| Name shown | `Charm` | **[BUNDLE]** `agent-launch/catalog/tui-agent-display-names.js` |
| Icon | Charm's own (bundled `crush-*.png`; favicon domain `charm.sh`) | **[BUNDLE]** `agent-status/presentation/agent-type-icon-agent.js`, `tui-agent-favicon-domains.js` |
| Command probed on PATH ("installed") | `crush`, no aliases, no extra required commands | **[BUNDLE]** `detectCmd: 'crush'` |
| Launch command | `crush` (no `launchCmd`, so it defaults to `detectCmd`) plus the agent's default args | **[BUNDLE]** `resolveTuiAgentConfig` |
| Default args on this machine | `--yolo` (Orca's YOLO flag for Charm) | **[SETTINGS]** `settings.agentDefaultArgs.crush`; **[BUNDLE]** `agent-launch/permissions/tui-agent-permissions.js` |
| Expected process name | `crush` (`expectedProcess` defaults to `detectCmd`) | **[BUNDLE]** `resolveTuiAgentConfig` |
| Prompt delivery | `promptInjectionMode: 'stdin-after-start'`: the prompt is never on argv; Orca types it into the TUI after start | **[BUNDLE]** `tui-agent-config.js`, `agent-launch/startup/tui-agent-startup.js` (`followupPrompt`) |
| Enabled | yes (`crush` is not in `settings.disabledTuiAgents`) | **[SETTINGS]** |

The same id, name and probed command are listed by the installed
`addisflava.llm-router` plugin (`worker/orca-agents.mjs`:
`{ id: 'crush', name: 'Charm', commands: ['crush'] }`), which mirrors
Orca's registry.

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
- A command line is also recognised by its first word's basename, so
  `/…/polytoken-orca/crush new` reads as a Charm launch. **[BUNDLE]**
  `recognizeAgentProcessFromCommandLine`.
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
  it. Tested with `--sessions-dir`/`--log-dir` pointed at a scratch folder
  and every `ORCA_*` variable unset.

## 3. The launch hook

- `agent.launch.before` (host API 1.3+) runs before Orca starts an agent
  CLI from any launcher: new tab, workspace create, CLI, automation,
  orchestration. Payload `{ agent, workspaceId, workspaceKind, terminalId?,
  command, env }`; `command` and `env` can be changed with `next`, or the
  launch refused with `{ deny }`. **[TYPES]**
- The payload carries **no path**: `workspaceId` only. The terminal is
  already in the workspace folder, which is what Polytoken uses.
- `env` arrives as `{}`; whatever a hook returns there is merged over the
  launch environment. The mask adds nothing. **[BUNDLE]** (the call site in
  `app.asar`, around `agent.launch.before`)
- **Not hooked**: restores of saved sessions, and launches carrying a
  resume origin or a provider session. Those run the agent's own command,
  which is why `bin/crush` must be on PATH as well. **[TYPES]** (hook
  summary) and **[BUNDLE]** (the same call site)
- A hook that throws, or runs past 2 s, counts as passing unless the
  manifest says `onError: "deny"`. The mask uses `pass`: a broken plugin
  must not stop other agents, and for Charm the PATH shim still applies.
  **[TYPES]**
- Orca also has a per-agent command override in settings
  (`settings.agentCmdOverrides`, empty on this machine). It was not used:
  it has no way to refuse a launch, and the process-name rule in §2 holds
  either way. **[SETTINGS]**

## 4. Status and resume

- Orca's agent-hook listener has no route for Charm: `POST /hook/crush`
  returns **404**, as do `/hook/charm` and `/hook/polytoken`;
  `/hook/pi` and `/hook/claude` return 204. **[PROBE]** 2026-11-27. Orca
  installs no hook script for Charm either (`~/.orca/agent-hooks/` has
  none).
- Charm has no title table and no identity rest signal in the bundle, so
  Orca's only evidence about a Charm terminal is the process name and
  generic terminal activity. **[BUNDLE]**
  `agent-status/title/tui-agent-rest-signal.js`
- Charm is not in the agent list of the host API's session-resume call, and
  nothing in the bundle maps a Charm session id to a resume command. A
  restored or resumed Charm terminal runs `crush` again. **[TYPES]**,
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
- There is no orchestrator option on `new`, and the mask passes none.

## 6. Verification log

| What | Date | Orca | Result |
|---|---|---|---|
| Plugin hook tests (`orca plugin test plugin`) | 2026-11-27 | 1.4.278 CLI | 12 pass |
| `orca plugin validate` / `orca plugin check` | 2026-11-27 | 1.4.278 CLI | valid; grants: trusted worker, no capabilities, hook `agent.launch.before` |
| Shim tests (`test/test_crush_shim.sh`) | 2026-11-27 | n/a | 16 pass |
| Legacy uninstaller tests | 2026-11-27 | n/a | 8 pass |
| Polytoken under the hard-link name, isolated | 2026-11-27 | n/a | works; process reported as `crush` (§2) |
| Launch from the Charm picker entry in a live Orca | — | — | **not yet run** (plugin awaits the operator's approval) |
| Orchestration `worker-start --agent crush` with a prompt | — | — | **not yet run** |
