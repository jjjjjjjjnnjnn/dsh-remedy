import { homedir } from 'node:os'
import { join } from 'node:path'

export function sessionRoot(env = process.env) {
  if (typeof env.DSH_SESSIONS === 'string' && env.DSH_SESSIONS.trim() !== '') return env.DSH_SESSIONS
  const home = env.HOME || env.USERPROFILE || homedir()
  return join(home, '.dsh', 'sessions')
}
