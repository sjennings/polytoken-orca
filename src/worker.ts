// Two palette commands; no hooks, so Orca never waits on this plugin to launch an agent.
// Orca transpiles this file when it loads: no build step.
import type { OrcaWorkerApi } from 'orca/worker'
import { BUNDLED_LAUNCHER, installLauncher, newSessionCommand } from './launcher'

export default function activate(orca: OrcaWorkerApi): void {
  orca.commands.register('polytoken.new', async () => {
    const context = await orca.host.call('workspace.readContext')
    const workspaceId = context?.workspaceId
    if (!workspaceId) {
      return 'Open a workspace first, then run this again.'
    }
    const { workspaces } = await orca.host.call('workspace.list')
    const workspace = workspaces.find((row) => row.id === workspaceId)
    // The launcher and Polytoken are files on this Mac, so a remote workspace cannot run them.
    if (!workspace || (workspace.hostId !== null && workspace.hostId !== 'local')) {
      return 'Polytoken sessions can only be opened in workspaces on this Mac.'
    }
    const { terminalId } = await orca.host.call('terminal.create', {
      workspaceId,
      title: 'Polytoken',
      command: newSessionCommand(BUNDLED_LAUNCHER)
    })
    // The session is already running; failing to bring it forward is not a failed command.
    await orca.host.call('terminal.focus', { terminalId }).catch((error: unknown) => {
      orca.log(`could not focus the new session: ${String(error)}`)
    })
    return 'Polytoken session opened.'
  })

  orca.commands.register('polytoken.installLauncher', () => {
    const path = installLauncher(process.env)
    return `Launcher installed. In Settings → Agents → Charm, set Command to: ${path}`
  })
}
