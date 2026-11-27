// Masks Orca's Charm agent (`crush`) with Polytoken: Orca asks this worker before it starts any
// agent CLI, and only a `crush` launch is changed. Orca transpiles this file when it loads.
import type { OrcaWorkerApi } from 'orca/worker'
import { MASKED_AGENT, planCrushLaunch } from './launch'

export default function activate(orca: OrcaWorkerApi): void {
  orca.hooks.on('agent.launch.before', (event, next) => {
    // Every other agent passes untouched, before anything here can fail.
    if (event.agent !== MASKED_AGENT) {
      return undefined
    }
    const plan = planCrushLaunch(event.command, process.env)
    if (plan.kind === 'deny') {
      orca.log(`refused a Charm launch: ${plan.reason}`)
      return { deny: plan.reason }
    }
    if (plan.kind === 'pass') {
      // The `crush` shim on PATH still turns this one into Polytoken.
      orca.log(`left a Charm launch unchanged: ${plan.reason}`)
      return undefined
    }
    const dropped = plan.dropped.length > 0 ? `, dropped ${plan.dropped.join(' ')}` : ''
    orca.log(`Charm launch runs ${plan.polytoken} as crush${dropped}`)
    return next({ ...event, command: plan.command })
  })
}
