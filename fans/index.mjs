// DM 回复插件入口：引擎启动时把看守拉起来，引擎退出就收走。
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

export const name = 'dm-reply'

const HERE = dirname(fileURLToPath(import.meta.url))
const DAEMON = join(HERE, 'core.mjs')
const ROOT = process.env.DSH_HOME || join(homedir(), '.dsh')

function scope() {
  try {
    const c = JSON.parse(readFileSync(join(ROOT, 'dm-reply', 'config.json'), 'utf8'))
    return ['owner', 'fans', 'all'].includes(c.scope) ? c.scope : 'owner'
  } catch { return 'owner' }
}

function alive(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

export function apply(ctx) {
  let child = null
  const start = () => {
    if (process.env.DMR_SKIP_DAEMON) return
    const pidFile = join(ROOT, 'dm-reply', scope(), 'daemon.pid')
    try {
      if (existsSync(pidFile)) {
        const pid = Number(readFileSync(pidFile, 'utf8').trim())
        if (pid && pid !== process.pid && alive(pid)) return
      }
    } catch {}
    try {
      mkdirSync(dirname(pidFile), { recursive: true })
      child = spawn(process.execPath, [DAEMON], { stdio: 'ignore', detached: false, env: process.env })
      child.on('exit', () => { child = null })
      writeFileSync(pidFile, String(child.pid))
    } catch (e) {
      ctx.logger?.warn?.('dm-reply: 启动失败', e?.message ?? e)
    }
  }
  start()
  ctx.on('dispose', () => { try { if (child) child.kill() } catch {} })
}
