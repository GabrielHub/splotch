import { createServer } from 'node:http'
import sirv from 'sirv'
import { serveXbox } from './xinput.ts'
import { serveRooms } from './rooms.ts'

const dev = process.argv.includes('--dev')
const server = createServer()
serveRooms(server)
serveXbox(server)
const app = dev
  ? (
      await (
        await import('vite-plus')
      ).createServer({
        server: { middlewareMode: true, hmr: { server, path: '/hmr' } },
        appType: 'spa',
      })
    ).middlewares
  : sirv('dist', {
      etag: true,
      brotli: true,
      gzip: true,
      setHeaders(res, pathname) {
        if (pathname.startsWith('/assets/'))
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        else if (pathname === '/' || pathname === '/index.html') res.setHeader('Cache-Control', 'no-cache')
        else if (
          pathname === '/fighter-core.bin' ||
          pathname === '/fighter-roster.bin' ||
          pathname === '/splotch.svg' ||
          pathname === '/mark.svg' ||
          pathname === '/band.mp3' ||
          pathname === '/trailer.mp4' ||
          pathname === '/trailer-av1.mp4'
        )
          res.setHeader('Cache-Control', 'public, max-age=86400')
      },
    })
server.on('request', (req, res) => {
  if (req.url === '/health') {
    res.end('ok')
    return
  }
  app(req, res)
})
server.listen(Number(process.env.PORT ?? 5173), process.env.HOST ?? (dev ? '127.0.0.1' : '0.0.0.0'), () => {
  const address = server.address()
  if (address && typeof address !== 'string')
    console.log('Splotch running at http://localhost:' + address.port)
})
