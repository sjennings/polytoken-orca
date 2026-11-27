# polytoken-orca

Run **Polytoken** as an agent inside the **Orca** desktop app, with no Orca
fork and no upstream changes, by masking an agent Orca already knows:
**Charm** (Charm's Crush, Orca agent id `crush`). Picking Charm in Orca, or
starting a worker with `--agent crush`, starts a Polytoken session in the
workspace.

Orca's agent list is built in and plugins cannot add an agent id, so the
mask has three small parts:

```
Orca launches Charm:  crush --yolo
        │
        ├─ hooked launch (new tab, workspace create, CLI, automation, orchestration)
        │     plugin/  "Polytoken as Charm"  (agent.launch.before, agent == crush only)
        │        ├─ polytoken missing        -> launch refused with a reason
        │        └─ otherwise                -> ~/.local/share/polytoken-orca/crush new
        │
        └─ unhooked launch (restored session, plugin off, typed by hand)
              bin/crush on PATH (shim)       -> ~/.local/share/polytoken-orca/crush new

~/.local/share/polytoken-orca/crush  =  the Polytoken binary, hard-linked under the name `crush`
```

- **`bin/crush`, the PATH shim.** Orca shows Charm as installed only when a
  `crush` command is on PATH. The shim answers that probe and turns a Crush
  command line into a Polytoken one.
- **The process alias.** Orca waits for a foreground process named `crush`
  before it types a prompt into a Charm terminal, and macOS names a process
  after the file it was started from. So Polytoken is not run as
  `polytoken`: the shim and the plugin keep a hard link to the Polytoken
  binary named `crush` in `~/.local/share/polytoken-orca/` (a copy when
  that folder is on another filesystem; never on PATH) and start that. It is
  re-linked whenever the real binary changes, for example after
  `polytoken update`.
- **`plugin/`, the Orca plugin.** A worker-only plugin on Orca's
  `agent.launch.before` hook. It rewrites a `crush` launch to the alias
  directly, and refuses the launch with a clear reason when Polytoken is
  not installed. Every other agent passes through before the plugin does
  anything.

The pinned Orca facts behind this, each with where it was read, are in
[`docs/orca-crush-contract.md`](docs/orca-crush-contract.md).

## How a launch is mapped

| Orca gives | Polytoken gets |
|---|---|
| `crush` | `crush new` (the alias, so really `polytoken new`) |
| `--yolo`, `-y` (Orca's Charm default) | dropped: Polytoken's permissions come from its own config |
| any other argument, for example default args you set for Charm in Orca | passed to `polytoken new` unchanged (`--model`, `--facet`, ...) |
| `continue [id]` or `attach [id]` as the first argument | kept as the subcommand, to resume by hand |
| workspace folder | the terminal's working directory: Orca starts the terminal in the workspace and Polytoken uses the current folder. The hook is not told the path, so no `--working-dir` is added |
| launch prompt | nothing on the command line. For Charm, Orca types the prompt into the running TUI once it sees the `crush` process |
| environment | unchanged. The plugin adds no variables; Orca's `ORCA_*` pane variables reach Polytoken as they would reach Crush |

Nothing here passes an orchestrator flag to Polytoken.

## Requirements

- macOS, `/bin/sh`.
- `polytoken` on PATH or in `~/.local/bin` (also looked for in
  `/opt/homebrew/bin` and `/usr/local/bin`).
- Orca 1.4.248 or newer (plugin hooks). Checked against 1.4.278.
- `jq`, only for the legacy uninstaller and its tests.

## Install

Three steps, all yours to run. Nothing in this repo installs itself.

### 1. Put the shim on PATH

```sh
ln -s "$PWD/bin/crush" ~/.local/bin/crush
```

Any folder on the PATH Orca sees will do. If the real Crush is installed,
whichever `crush` comes first on PATH wins; this shim does not look for it.

### 2. Install the Orca plugin

```sh
orca plugin install "$PWD/plugin" --json
```

The plugin runs code, so the first run stops with `approval_required` and
prints what it would be granted (a trusted worker, no capabilities, one hook:
`agent.launch.before`) and the same command with `--approve <fingerprint>`.
Read it, then run that command. The fingerprint is bound to the plugin's
files and version, so take it from Orca's output, not from notes.

While working on the plugin, `orca plugin dev load "$PWD/plugin"` loads the
folder in place instead and reloads it on change.

### 3. Retire the Pi masquerade, if it was installed

Earlier versions masked Orca's Pi agent and left seven `orca-pi-bridge-*`
entries in `~/.config/polytoken/hooks.json`. Left in place they report a
Polytoken session in a Charm terminal to Orca as Pi. Remove them once:

```sh
sh legacy/uninstall-pi-bridge.sh
```

It removes only those seven entries, the two scripts in
`~/.config/polytoken/orca-bridge/`, and `~/.local/bin/pi` when that is still
our shim (a real `pi` is left alone). Any other hook entry is kept. The
folder stays if it still holds `pi-polytoken.argv.log`; delete it by hand.

### In Orca

Charm must be enabled in **Settings → Agents** (it is on this machine). It then
appears in the agent picker as installed.

## Daily use

- **Launch**: pick **Charm**, or `orca orchestration worker-start --agent crush ...`.
  A Polytoken TUI starts in the workspace.
- **What Orca shows**: the name **Charm** and Charm's icon, on the tab, in
  the picker and in telemetry. Orca has no way to rename a built-in agent.
- **Resume by hand**: `crush continue` (picker) or `crush continue <id>` in
  a workspace terminal reopens a session, still under the name `crush`.
- **Plugin log**: `orca plugin logs local.polytoken-crush` shows each
  rewrite or refusal.

## Known limitations

- **Not yet smoke-tested in a live Orca.** The hook, the shim and the
  alias are covered by tests, and Polytoken was run under the hard-link
  name in isolation (it works, and macOS reports the process as `crush`).
  A launch from Orca's picker and an orchestration dispatch still need a
  first run once the plugin is approved.
- **Status chips are coarse.** Orca has no status hooks for Charm (its
  listener has no `/hook/crush` route), so there is no `working / blocked /
  done` reporting from Polytoken. Orca only knows a `crush` process is in
  the terminal. The retired Pi bridge reported status through `/hook/pi`;
  that route labels the terminal as Pi, so it was not carried over.
- **No session resume from Orca.** Orca keeps no session identity for
  Charm. Its Resume, a restored terminal or a woken workspace starts
  `crush` again, which opens a *new* Polytoken session. Use
  `crush continue` to get back to a conversation.
- **Daemons are named `crush` too.** A Polytoken session started this way
  runs its daemon from the alias, so `ps` and Activity Monitor show `crush`.
  `polytoken sessions` and `polytoken reap` handle these sessions normally.
- **Launches the plugin leaves alone.** A Charm command that is not a plain
  `crush ...` line (a command override, or default args using `$VAR`, `;`,
  `&&`) is passed through unchanged for the shell and the PATH shim.
- **Other launch hooks still run.** A plugin that points agents at a proxy
  through environment variables (for example an LLM router) treats this
  launch as Crush. Turn Charm off there if Polytoken should not be routed.
- macOS only.

## Tests

```sh
for t in test/test_*.sh; do sh "$t" || exit 1; done   # shim (16) + legacy uninstaller (8)
orca plugin test plugin                                # launch hook (12 tests)
orca plugin validate plugin && orca plugin check plugin
```

None of them need a running Orca, a real Polytoken or a real Crush. The
plugin tests run the hook as Orca would and cover: a `crush` launch
rewritten, every other agent untouched, and the refusal when Polytoken is
missing.

## Uninstall

```sh
orca plugin uninstall local.polytoken-crush
rm ~/.local/bin/crush                       # the symlink from step 1
rm -rf ~/.local/share/polytoken-orca        # the process alias
```

## Re-checking after an Orca update

Orca updates itself, and the mask depends on facts in its bundle. After an
update, compare `docs/orca-crush-contract.md` §1 with the files it names:
the agent id, the probed command, `expectedProcess` and how the prompt is
delivered for `crush`. If Orca gains a way to register agents, or a native
Polytoken entry, retire the mask in favour of it.
