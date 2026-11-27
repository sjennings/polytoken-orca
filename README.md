# polytoken-orca

Run **Polytoken** as an agent inside the **Orca** desktop app, with no Orca
fork and no upstream changes, by masking an agent Orca already knows:
**Charm** (Charm's Crush, Orca agent id `crush`). Picking Charm in Orca, or
starting a worker with `--agent crush`, starts a Polytoken session in the
workspace.

Orca's agent list is built in, so the mask is one script, `bin/crush`, used
as Charm's command:

```
Orca launches Charm:   <Charm's command> --yolo [your arguments]
                              │
                        bin/crush            drops --yolo, keeps the alias current
                              │
        ~/.local/share/polytoken-orca/crush new [your arguments]
                              =  the Polytoken binary, hard-linked under the name `crush`
```

## Why not just set Charm's command to `polytoken`

Orca lets you set a command for each agent, so `polytoken` looks like the
whole answer. It fails twice (both seen on Orca 1.4.280):

1. **`--yolo`.** With an agent set to full access, Orca adds that agent's
   bypass flag to the command. For Charm it is `--yolo`, so Orca runs
   `polytoken '--yolo'` and Polytoken exits with `unexpected argument`.
2. **The process name.** Orca treats a terminal as running Charm, and
   submits a prompt to it, only while the foreground process is named
   `crush`. Started as `polytoken`, the session opens but Orca sees no
   agent: a launch prompt or an orchestration dispatch is not delivered.

`bin/crush` handles both. macOS names a process after the file it was
started from, and a symlink or a wrapper script does not change that, so the
script keeps a hard link to the Polytoken binary named `crush` in
`~/.local/share/polytoken-orca/` (a copy when that folder is on another
filesystem; never on PATH) and starts that. The link is re-made whenever the
real binary changes, for example after `polytoken update`.

The pinned Orca facts behind this, each with where it was read, are in
[`docs/orca-crush-contract.md`](docs/orca-crush-contract.md).

## Set up

In Orca, **Settings → Agents → Charm**:

- **Command**: the full path of `bin/crush` in your checkout of this repo,
  for example `/Volumes/LumSSD/Users/wire2k/Projects/polytoken-orca/bin/crush`.
- **Arguments**: empty, or any `polytoken new` options you want on every
  launch (`--model ...`, `--facet ...`).
- Leave Charm enabled. Its permission setting does not matter: `--yolo` is
  dropped either way.

That is all. With a command set, Orca checks that command instead of looking
for `crush` on PATH, so nothing needs to be linked into `~/.local/bin`.

Alternative, with nothing set in Orca: put the script on PATH as `crush`
(`ln -s "$PWD/bin/crush" ~/.local/bin/crush`) and leave Charm's command
empty. Use one or the other.

If Charm does not appear in the agent picker straight away, restart Orca:
the window keeps a cached scan of installed agents. `orca agent installed`
asks the host directly and shows what Orca counts as launchable.

### Retire the Pi masquerade, if it was installed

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

## How a launch is mapped

| Orca gives | Polytoken gets |
|---|---|
| the command alone | `crush new` (the alias, so really `polytoken new`) |
| `--yolo`, `-y` | dropped: Polytoken's permissions come from its own config |
| any other argument, such as the ones you set for Charm in Orca | passed to `polytoken new` unchanged |
| `continue [id]` or `attach [id]` as the first argument | kept as the subcommand, to resume by hand |
| workspace folder | the terminal's working directory: Orca starts the terminal in the workspace and Polytoken uses the current folder |
| launch prompt | nothing on the command line. For Charm, Orca types the prompt into the running TUI once it sees the `crush` process |
| environment | unchanged; Orca's `ORCA_*` pane variables reach Polytoken as they would reach Crush |

Nothing here passes an orchestrator flag to Polytoken.

## Daily use

- **Launch**: pick **Charm**, `orca agent launch --agent crush`, or
  `orca orchestration worker-start --agent crush ...`. A Polytoken TUI
  starts in the workspace.
- **What Orca shows**: the name **Charm** and Charm's icon, on the tab, in
  the picker and in telemetry. Orca has no way to rename a built-in agent.
- **Resume by hand**: `<path>/bin/crush continue` (picker) or
  `... continue <id>` in a workspace terminal reopens a session, still under
  the name `crush`.

## Known limitations

- **Status chips are coarse.** Orca has no status hooks for Charm (its
  listener has no `/hook/crush` route), so there is no `working / blocked /
  done` reporting from Polytoken. Orca only knows a `crush` process is in
  the terminal. The retired Pi bridge reported status through `/hook/pi`;
  that route labels the terminal as Pi, so it was not carried over.
- **No session resume from Orca.** Orca keeps no session identity for
  Charm. Its Resume, a restored terminal or a woken workspace runs Charm's
  command again, which opens a *new* Polytoken session. Use
  `crush continue` to get back to a conversation.
- **Daemons are named `crush` too.** A Polytoken session started this way
  runs its daemon from the alias, so `ps` and Activity Monitor show `crush`.
  `polytoken sessions` and `polytoken reap` handle these sessions normally.
- **Launch plugins still run.** An Orca plugin that points agents at a
  proxy through environment variables (for example an LLM router) treats
  this launch as Crush. Turn Charm off there if Polytoken should not be
  routed.
- macOS only.

## Requirements

- macOS, `/bin/sh`.
- `polytoken` on PATH or in `~/.local/bin` (also looked for in
  `/opt/homebrew/bin` and `/usr/local/bin`).
- Orca with per-agent commands in Settings → Agents. Checked against
  1.4.280.
- `jq`, only for the legacy uninstaller and its tests.

## Tests

```sh
for t in test/test_*.sh; do sh "$t" || exit 1; done   # crush script (17) + legacy uninstaller (8)
```

They need no running Orca, no real Polytoken and no real Crush.

## Uninstall

Clear Charm's command in Orca's Settings → Agents (or remove the `crush`
link from PATH), then:

```sh
rm -rf ~/.local/share/polytoken-orca        # the process alias
```

## Re-checking after an Orca update

Orca updates itself, and the mask depends on facts in its bundle. After an
update, compare `docs/orca-crush-contract.md` §1 and §2 with the files they
name: the agent id, the flag Orca adds, `expectedProcess` and how the prompt
is delivered for `crush`. If Orca gains a way to register agents, or a
native Polytoken entry, retire the mask in favour of it.
