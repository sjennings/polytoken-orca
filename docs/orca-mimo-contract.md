# Orca ⇄ MiMo Code contract (pinned)

The facts about Orca that running Polytoken as MiMo Code (`mimo-code`)
depends on, each with where it was read, so drift can be re-checked quickly
after Orca updates itself. Read on 2026-12-22 from **production Orca
1.4.319** with Polytoken **0.10.3**, on the operator's Mac.

Provenance keys:

- **[BUNDLE]** — Orca's own code in the installed app, under
  `/Applications/Orca.app/Contents/Resources/`: readable CommonJS in
  `app.asar.unpacked/out/shared/…`, and minified code in
  `orcad-template/orcad-server.js` and inside `app.asar`.
- **[LIVE]** — observed in the running Orca through the `orca` CLI.
- **[SETTINGS]** — the operator's live settings, read without writing (§3).
- **[LOCAL]** — run on this machine, outside Orca.

## 1. The MiMo Code agent in Orca

| Fact | Value | Source |
|---|---|---|
| Agent id | `mimo-code` | **[BUNDLE]** `agent-launch/catalog/tui-agent-config.js` |
| Name shown | `MiMo Code` | **[BUNDLE]** `agent-launch/catalog/tui-agent-display-names.js` |
| Default command | `mimo` (`detectCmd`) | **[BUNDLE]** `tui-agent-config.js` |
| Command override | `settings.agentCmdOverrides["mimo-code"]` replaces the default command | **[SETTINGS]**, **[LIVE]** |
| Flag Orca adds | none seen; the launch ran `polytoken new --prompt '…'` | **[LIVE]** |
| Launch prompt | `promptInjectionMode: 'flag-prompt'`: passed as `--prompt` | **[BUNDLE]** `tui-agent-config.js`; **[LIVE]** |
| Worker brief | `worker-start` starts `polytoken new` without `--prompt`; Orca puts the brief into the open session | **[LIVE]** |
| Opens as | chat by default; must be set to CLI (`settings.nativeChatProviders["mimo-code"]: false`) | **[SETTINGS]**, **[LIVE]** |

## 2. How Orca recognizes a running agent

- `isTerminalRunningAgent` looks at the terminal title, the last agent
  status and the foreground process name. **[BUNDLE]** `orcad-server.js`
- `polytoken` is not a name it knows. `orca orchestration dispatch --inject`
  refuses such a terminal with `no_agent_detected`, and lists the names it
  accepts (`mimo` is one). **[LIVE]**
- `orca terminal send --text … --enter` to a `polytoken` process returns no
  `submit` receipt: the text is typed as raw input. **[LIVE]**

## 3. Where Orca keeps its settings

- Live settings are in SQLite:
  `~/Library/Application Support/orca/profiles/local-default/profile-state.db`,
  table `profile_state_documents`, row `domain = 'settings'`, a JSON
  payload. Read it with `sqlite3 -readonly`; never write it.
- `profiles/local-default/orca-data.json` beside it is a **stale export**.
- Keys that matter: `agentCmdOverrides["mimo-code"]` (the command) and
  `nativeChatProviders["mimo-code"]` (chat or CLI).
- The **Command** field in Settings saved only after pressing Return in it,
  not after clicking elsewhere. **[LIVE]**

## 4. Status and resume

- Orca reads the Program Status Protocol (OSC 7501,
  `shared/program-status/protocol.js` **[BUNDLE]**), and Polytoken's TUI
  emits it: `state=idle|working|done:app=polytoken` **[LOCAL]**.
  `orca worktree ps` lists the terminal with `agentType: polytoken`
  **[LIVE]**.
- For a MiMo Code session it has recorded, Orca's resume command is
  `mimo --session <id>` **[BUNDLE]**. What Orca does on resume when Polytoken
  is running instead was **not tested**.

## 5. Polytoken surface used

From `polytoken --help` and `polytoken new --help` **[LOCAL]**:

- `polytoken new` starts a daemon session and attaches the TUI in the
  current folder. Options include `--prompt`, `--model` and `--facet`.
- `polytoken continue [id]` resumes a session; `polytoken attach [id]`
  reattaches a running one.
- An unknown flag is an error: `unexpected argument`. If Orca starts adding
  a flag for `mimo-code`, launches will fail this way.
- There is no orchestrator option on `new`, and none is passed.

## 6. Orca plugins

- Plugins cannot define agents. `contributes.agentHarnesses` is reserved and
  must be empty **[BUNDLE]**
  (`shared/plugins/contributions/plugin-contribution-points.js`).
- An installed plugin's folder is named after its content, so its path
  changes with every update. **[LIVE]**

## 7. Verification log

All with MiMo Code's command set to `polytoken new`, opened as CLI, unless
the row says otherwise.

| What | Date | Orca | Result |
|---|---|---|---|
| `orca agent launch --agent mimo-code --prompt …` | 2026-12-22 | 1.4.319 | ✅ ran `polytoken new --prompt '…'`; answered |
| `orca orchestration worker-start --agent mimo-code` | 2026-12-22 | 1.4.319 | ✅ 3 of 3 workers got the brief, did the task and reported `worker_done`. One asked a question with `ask` and used the reply; one received a message sent while it was working |
| `orca orchestration send --to dispatch:<id>` to a worker that had already reported | 2026-12-22 | 1.4.319 | ✅ the task was done, but in a new terminal (`delivery: started_fresh`), so without the first worker's conversation |
| `orca orchestration dispatch --inject` into a running session | 2026-12-22 | 1.4.319 | ❌ refused 9 of 9 times, `no_agent_detected` |
| `polytoken new` in a plain Orca terminal, then `orca terminal send --enter` | 2026-12-22 | 1.4.319 | ⚠️ the text arrived and was answered, without a `submit` receipt; in a later try a line break in the text was lost |
