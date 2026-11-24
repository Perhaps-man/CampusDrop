import { readFileSync, existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { fileURLToPath } from 'node:url'
import sirv from 'sirv'
import { attachSignaling } from './signaling.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const dev = process.argv.includes('--dev')
const {
  HOST = '0.0.0.0', PORT = '5173', TLS_KEY, TLS_CERT,
  ICE_SERVERS_JSON = '[]', ICE_TRANSPORT_POLICY = 'all',
} = process.env
const iceServers = JSON.parse(ICE_SERVERS_JSON)
if (!Array.isArray(iceServers) || iceServers.some((entry) => {
  if (!entry || typeof entry !== 'object') return true
  const urls = typeof entry.urls === 'string' ? [entry.urls] : entry.urls
  return !Array.isArray(urls) || urls.length === 0
    || urls.some((url) => typeof url !== 'string' || !/^(stuns?|turns?):/i.test(url))
})) {
  throw new Error('ICE_SERVERS_JSON 必须是有效的 RTCIceServer 数组。')
}
if (!['all', 'relay'].includes(ICE_TRANSPORT_POLICY)) {
  throw new Error('ICE_TRANSPORT_POLICY 只接受 all 或 relay。')
}
if (Boolean(TLS_KEY) !== Boolean(TLS_CERT)) throw new Error('请同时设置 TLS_KEY 与 TLS_CERT。')
if (!dev && !existsSync(new URL('../dist/index.html', import.meta.url))) {
  throw new Error('请先执行 npm run build。')
}

const rtcConfig = JSON.stringify({ iceServers, iceTransportPolicy: ICE_TRANSPORT_POLICY })
let serve
let vite
function handleRequest(request, response) {
  const url = request.url?.split('?')[0]
  if (request.method === 'GET' && (url === '/health' || url === '/api/config')) {
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    response.end(url === '/health' ? '{"ok":true}' : rtcConfig)
    return
  }
  serve(request, response, () => {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    response.end('页面不存在')
  })
}

const server = TLS_KEY
  ? createHttpsServer({ key: readFileSync(TLS_KEY), cert: readFileSync(TLS_CERT) }, handleRequest)
  : createHttpServer(handleRequest)

if (dev) {
  const { createServer } = await import('vite')
  vite = await createServer({
    root,
    server: { middlewareMode: true, ws: { server } },
  })
  serve = vite.middlewares
} else {
  serve = sirv(dist)
}

const closeSignaling = attachSignaling(server, { allowOtherUpgrades: dev })
server.listen(Number(PORT), HOST, () => {
  console.log(`CampusDrop · ${TLS_KEY ? 'https' : 'http'}://localhost:${PORT}`)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    closeSignaling()
    try {
      await vite?.close()
    } finally {
      server.close(() => process.exit(0))
    }
  })
}
