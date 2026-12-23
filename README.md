# polytoken-orca

Run **Polytoken** as an agent inside the **Orca** desktop app, without
forking or patching Orca.

Orca's agent list is built in, so Polytoken borrows a place on it: **Charm**
(Charm's Crush, Orca agent id `crush`). Once set up, picking Charm in Orca,
or starting a worker with `--agent crush`, opens a Polytoken session in the
workspace.

One script, `bin/crush`, does this. You set it as Charm's command:

```
Orca launches Charm:   <Charm's command> --yolo [your arguments]
                              │
                        bin/crush            drops --yolo, keeps the alias current
                              │
        ~/.local/share/polytoken-orca/crush new [your arguments]
                              =  the Polytoken binary, hard-linked under the name `crush`
```

The repo is also an Orca plugin, which adds a command to open Polytoken
directly and another to install the script.

## Requirements

- macOS.
- `polytoken` on PATH or in `~/.local/bin`, `/opt/homebrew/bin` or
  `/usr/local/bin`.
- Orca 1.4.280 or later. Last checked with Orca 1.4.319 and Polytoken
  0.10.3.
- `jq`, only for the legacy uninstaller and its tests.

## Install the plugin

From a checkout of this repo:

```sh
orca plugin install "$PWD"
```

Orca lists the access the plugin asks for and prints the same command with
`--approve <fingerprint>`. Run that one to accept. There is no build step.

The plugin adds two entries to the command palette:

- **Polytoken: New Session** opens Polytoken in the focused workspace. It
  works without setting up Charm, but only in workspaces on this Mac.
- **Polytoken: Install Launcher for Charm** copies `bin/crush` to
  `~/.local/share/polytoken-orca/launcher/crush` and shows you that path.
  Run it again after updating the plugin.

To get Polytoken in the agent picker, or as an orchestration worker, you
also need the Charm setting below. A plugin cannot do that part: Orca
1.4.319 reserves `agentHarnesses`, the manifest field for new agents, and
refuses any plugin that uses it.

## Set up Charm

In Orca, open **Settings → Agents → Charm** and set:

- **Command**: the path that Install Launcher showed you. If you are not
  using the plugin, use the full path of `bin/crush` in your checkout, such
  as `/path/to/polytoken-orca/bin/crush`.
- **Arguments**: empty, or any `polytoken new` options you want on every
  launch (`--model ...`, `--facet ...`).

Leave Charm enabled. Its permission setting has no effect here, because
`--yolo` is always dropped.

If you would rather not set a command, link the script onto PATH and leave
Charm's command empty:

```sh
ln -s "$PWD/bin/crush" ~/.local/bin/crush
```

If Charm is missing from the agent picker, restart Orca, because the window
caches its scan of installed agents. `orca agent installed` asks Orca
directly and lists what it can launch.

### If you used the older Pi version

Earlier versions stood in for Orca's Pi agent and left seven
`orca-pi-bridge-*` entries in `~/.config/polytoken/hooks.json`. While they
are there, Orca is told that a Polytoken session in a Charm terminal is Pi.
Remove them once:

```sh
sh legacy/uninstall-pi-bridge.sh
```

This removes those seven entries, the two scripts in
`~/.config/polytoken/orca-bridge/`, and `~/.local/bin/pi` if it is still our
shim. A real `pi` and all other hook entries are left alone. If the folder
still holds `pi-polytoken.argv.log`, it stays; delete it by hand.

## Daily use

- **Launch**: pick **Charm**, or run `orca agent launch --agent crush` or
  `orca orchestration worker-start --agent crush ...`. To skip Charm, use
  **Polytoken: New Session**.
- **Name and icon**: the picker shows **Charm** with Charm's icon. Orca has
  no way to rename a built-in agent.
- **Status**: Polytoken tells Orca when it is idle, working or done (through
  the terminal, OSC 7501), and `orca worktree ps` lists it as `polytoken`.
- **Resume a session**: in a workspace terminal, run
  `<path>/bin/crush continue` to pick one, or `<path>/bin/crush continue <id>`.

## Known limitations

- **Resuming from Orca opens a new session.** Orca does not track Charm
  sessions, so its Resume, a restored terminal or a woken workspace runs
  Charm's command again. Use `crush continue` to return to a conversation.
- **A launch prompt can get lost.** This happened once in the live launches
  on Orca 1.4.319: Polytoken took 11 seconds to open, probably because of its
  update check, and the prompt never appeared. The session still works, so
  send the prompt again.
- **Orca cannot confirm that Polytoken received a prompt.** It submits the
  prompt but reports the provider as `unsupported`. Check the terminal.
- **Daemons are named `crush` too**, so that is what `ps` and Activity
  Monitor show. `polytoken sessions` and `polytoken reap` work as usual.
- **Orca plugins treat these launches as Crush.** If one routes agents
  through a proxy using environment variables, such as an LLM router, turn
  Charm off there unless you want Polytoken routed.

## How it works

### Why the command can't just be `polytoken`

It fails for two reasons, both seen on Orca 1.4.280 and still true on
1.4.319:

1. **`--yolo`.** When an agent has full access, Orca adds that agent's
   bypass flag to the command. Charm's is `--yolo`, and Polytoken exits with
   `unexpected argument`.
2. **The process name.** Orca submits prompts to a Charm terminal only while
   its foreground process is named `crush`. Under the name `polytoken` the
   session opens, but Orca types prompts as raw input instead of submitting
   them to an agent.

macOS names a process after the file it was started from, and a symlink or a
wrapper script does not change that. So `bin/crush` keeps a hard link to the
Polytoken binary, named `crush`, in `~/.local/share/polytoken-orca/`, and
starts that. If the folder is on another filesystem it makes a copy instead.
The folder is never on PATH, and the link is remade whenever the real binary
changes, for example after `polytoken update`.

### What Polytoken receives

| Orca gives | Polytoken gets |
|---|---|
| the command alone | `crush new` (the alias, so really `polytoken new`) |
| `--yolo`, `-y` | dropped; Polytoken's permissions come from its own config |
| any other argument, such as the ones you set for Charm | passed to `polytoken new` unchanged |
| `continue [id]` or `attach [id]` as the first argument | kept as the subcommand, to resume by hand |
| workspace folder | the terminal's working directory |
| launch prompt | nothing on the command line; Orca pastes it into the running TUI |
| environment | unchanged, including Orca's `ORCA_*` pane variables |

Polytoken is never given an orchestrator flag.

### Why the plugin has no launch hook

Orca would wait for the hook before starting every agent, not only Charm,
and would not call it for restored sessions. Charm's command setting covers
both cases.

## Tests

```sh
for t in test/test_*.sh; do sh "$t" || exit 1; done   # launcher (17) + legacy uninstaller (8)
orca plugin test .                                      # plugin commands (4)
```

They use stubs, so they need no running Orca, Polytoken or Crush.

## Uninstall

Clear Charm's command in Settings → Agents, or remove the `crush` link from
PATH. Then:

```sh
orca plugin uninstall local.polytoken       # `orca plugin list` shows the key
rm -rf ~/.local/share/polytoken-orca        # the process alias and launcher copy
```

## After an Orca update

Orca updates itself, and this setup depends on details of its code. They are
recorded in [`docs/orca-crush-contract.md`](docs/orca-crush-contract.md),
each with where it was read. After an update, re-check §1, §2 and §7: the
agent id, the flag Orca adds, `expectedProcess`, and how the prompt is
delivered for `crush`.

If Orca starts accepting `agentHarnesses` in plugins, or adds Polytoken
itself, use that instead of the Charm stand-in.
