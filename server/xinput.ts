import { spawn } from 'node:child_process'
import type { Server } from 'node:http'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { WebSocketServer } from 'ws'

// Optional, local-only alternative for embedded browsers without a working
// Gamepad API. Only an explicit connection from the loopback game can start
// a reader. The helper stops when the last player switches back or leaves.
export function serveXbox(server: Server) {
  if (process.platform !== 'win32') return
  const pads = new WebSocketServer({ noServer: true, maxPayload: 32 })
  let reader: ReturnType<typeof spawn> | undefined
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/local-xinput') return
    const host = req.headers.host ?? ''
    const address = req.socket.remoteAddress ?? ''
    if (
      !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) ||
      !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) ||
      req.headers.origin !== 'http://' + host
    ) {
      socket.destroy()
      return
    }
    pads.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      ws.on('close', () => {
        if (!pads.clients.size) {
          reader?.kill()
          reader = undefined
        }
      })
      if (reader) return
      const code = readFileSync(fileURLToPath(new URL('./xinput.cs', import.meta.url)), 'utf8')
      const script =
        "$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n" + code + "\n'@\n[LocalXbox]::Run()"
      const proc = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
      reader = proc
      const stop = () => {
        if (proc !== reader) return
        reader = undefined
        for (const peer of pads.clients) peer.close(1011, 'XInput unavailable')
      }
      proc.once('exit', stop)
      proc.once('error', stop)
      createInterface({ input: proc.stdout }).on('line', (line) => {
        if (proc !== reader || !line.startsWith('[')) return
        for (const peer of pads.clients)
          if (peer.readyState === 1 && peer.bufferedAmount < 1024) peer.send(line)
      })
    })
  })
  server.on('close', () => reader?.kill())
}
