# polytoken-orca

Run **Polytoken** as an agent inside the **Orca** desktop app, without
forking or patching Orca.

Orca's agent list is built in, so Polytoken borrows a place on it: **MiMo
Code** (Orca agent id `mimo-code`). Once you set its command to
`polytoken new`, picking MiMo Code in Orca, or starting a worker with
`--agent mimo-code`, opens a Polytoken session in the workspace.

That takes two settings and no code. The repo adds an optional Orca plugin
with a command that opens Polytoken directly, and records what was tested.

## Requirements

- macOS.
- `polytoken` on the PATH of Orca's terminals.
- Orca 1.4.280 or later for the plugin. The MiMo Code setup was tested only
  on Orca 1.4.319 with Polytoken 0.10.3.
- `jq`, only for the legacy uninstaller and its tests.

## Set up MiMo Code

In Orca, open **Settings → Agents → MiMo Code** and set:

- **Command**: `polytoken new`, plus any options you want on every launch
  (`--model ...`, `--facet ...`). Press Return to save it; clicking
  elsewhere may not.
- **Open as**: CLI. The default is Chat, which does not work with Polytoken.

Leave MiMo Code enabled. While this is set, Orca no longer starts the real
MiMo Code.

## Install the plugin

The plugin is optional. From a checkout of this repo:

```sh
orca plugin install "$PWD"
```

Orca lists the access the plugin asks for and prints the same command with
`--approve <fingerprint>`. Run that one to accept. There is no build step.

It adds **Polytoken: New Session** to the command palette, which opens
Polytoken in the focused workspace. This works without the MiMo Code
settings, but only in workspaces on this Mac.

The plugin cannot add Polytoken to the agent picker: Orca 1.4.319 reserves
`agentHarnesses`, the manifest field for new agents, and refuses any plugin
that uses it.

## If you used the older Pi version

Earlier versions stood in for Orca's Pi agent and left seven
`orca-pi-bridge-*` entries in `~/.config/polytoken/hooks.json`. While they
are there, Orca is told that a Polytoken session is Pi. Remove them once:

```sh
sh legacy/uninstall-pi-bridge.sh
```

This removes those seven entries, the two scripts in
`~/.config/polytoken/orca-bridge/`, and `~/.local/bin/pi` if it is still our
shim. A real `pi` and all other hook entries are left alone. If the folder
still holds `pi-polytoken.argv.log`, it stays; delete it by hand.

## Daily use

- **Launch**: pick **MiMo Code**, or run
  `orca agent launch --agent mimo-code` or
  `orca orchestration worker-start --agent mimo-code ...`. You can also use
  **Polytoken: New Session**.
- **Name and icon**: the picker shows MiMo Code's name and icon. Orca has no
  way to rename a built-in agent.
- **Status**: Polytoken tells Orca when it is idle, working or done (through
  the terminal, OSC 7501), and `orca worktree ps` lists it as `polytoken`.
- **Workers**: a worker can ask its coordinator questions and take messages
  while it works. If you send it more after it has reported, Orca starts a
  new session, without the earlier conversation.
- **Resume a session**: in a workspace terminal, run `polytoken continue` to
  pick one, or `polytoken continue <id>`.

## Known limitations

- **Orca refuses `orca orchestration dispatch --inject` into a Polytoken
  session**, with `no_agent_detected`. It looks for a process name or
  terminal title it knows, and `polytoken` is not one. Use `worker-start`.
- **Text sent to an open session is typed, not submitted as a prompt.**
  `orca terminal send --enter` does reach Polytoken, but Orca gives no
  receipt for it, and a line break in the text was lost in testing.
- **Resuming from Orca is not tested.** Use `polytoken continue` to return to
  a conversation.

## How it works

Most agents in Orca's list cannot run Polytoken directly. Orca may add a
permission flag that Polytoken rejects, or wait for a process with the
agent's own name before it pastes the prompt. For MiMo Code it adds no flag,
and it passes the launch prompt as `--prompt`, which `polytoken new` accepts:

```
Orca launches MiMo Code:   polytoken new --prompt '<your prompt>'
```

A worker's brief is different: Orca starts `polytoken new` and pastes the
brief into the open session.

The plugin has no launch hook. Orca would wait for one before starting every
agent, not only this one, and would not call it for restored sessions.

## Tests

```sh
sh test/test_uninstall_pi_bridge.sh   # legacy uninstaller (8)
orca plugin test .                    # plugin command (2)
```

They use stubs, so they need no running Orca or Polytoken.

## Uninstall

In Settings → Agents → MiMo Code, clear **Command** and set **Open as** back
to Chat. Then:

```sh
orca plugin uninstall local.polytoken   # `orca plugin list` shows the key
rm -rf ~/.local/share/polytoken-orca    # only there if you used a version before 0.3.0
```

## After an Orca update

Orca updates itself, and this setup depends on details of its code. They are
recorded in [`docs/orca-mimo-contract.md`](docs/orca-mimo-contract.md), each
with where it was read. After an update, check that Orca still passes the
`mimo-code` prompt as `--prompt` and adds no flag of its own.

If Orca starts accepting `agentHarnesses` in plugins, or adds Polytoken
itself, use that instead.
