import { randomInt, randomUUID } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const roomPattern = /^[2-9A-HJ-NP-Z]{6}$/
const trafficLimit = 160
const connectionLimit = 256

function makeCode(rooms) {
  let code
  do {
    code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
  } while (rooms.has(code))
  return code
}

function send(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
}

function validOrigin(request) {
  try {
    return new URL(request.headers.origin).host === request.headers.host
  } catch {
    return false
  }
}

function readSignal(message) {
  const { kind, data } = message
  if (!data || typeof data !== 'object') return
  if (kind === 'offer' || kind === 'answer') {
    if (data.type === kind && typeof data.sdp === 'string' && data.sdp.length <= 48_000) {
      return { type: kind, sdp: data.sdp }
    }
    return
  }
  if (kind !== 'ice' || typeof data.candidate !== 'string' || data.candidate.length > 4096) return
  if (data.sdpMid != null && (typeof data.sdpMid !== 'string' || data.sdpMid.length > 64)) return
  if (data.sdpMLineIndex != null && (!Number.isInteger(data.sdpMLineIndex) || data.sdpMLineIndex < 0)) return
  if (data.usernameFragment != null && (typeof data.usernameFragment !== 'string' || data.usernameFragment.length > 256)) return
  return {
    candidate: data.candidate,
    sdpMid: data.sdpMid ?? null,
    sdpMLineIndex: data.sdpMLineIndex ?? null,
    usernameFragment: data.usernameFragment ?? null,
  }
}

export function attachSignaling(server, { allowOtherUpgrades = false } = {}) {
  const rooms = new Map()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })

  function upgrade(request, socket, head) {
    if (request.url !== '/signal') {
      if (!allowOtherUpgrades) socket.destroy()
      return
    }
    if (!validOrigin(request) || wss.clients.size >= connectionLimit) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    wss.handleUpgrade(request, socket, head, (client) => wss.emit('connection', client))
  }
  server.on('upgrade', upgrade)

  function leave(client) {
    const room = client.room
    if (!room) return
    client.room = undefined
    room.members.delete(client)
    room.session = undefined
    if (room.members.size === 0) rooms.delete(room.code)
    for (const peer of room.members) send(peer, { type: 'peer-left' })
  }

  function enter(client, room) {
    client.room = room
    room.members.add(client)
    send(client, { type: 'room', code: room.code })
    if (room.members.size !== 2) return
    room.session = randomUUID()
    const [initiator, responder] = room.members
    send(initiator, { type: 'peer-ready', session: room.session, initiator: true })
    send(responder, { type: 'peer-ready', session: room.session, initiator: false })
  }

  function handle(client, message) {
    const error = (text) => send(client, { type: 'error', message: text })
    switch (message.type) {
      case 'create': {
        if (client.room) return error('请先离开当前房间。')
        const room = { code: makeCode(rooms), members: new Set(), session: undefined }
        rooms.set(room.code, room)
        enter(client, room)
        return
      }
      case 'join': {
        if (client.room) return error('请先离开当前房间。')
        if (typeof message.code !== 'string' || !roomPattern.test(message.code)) {
          return error('请输入有效的 6 位房间码。')
        }
        const room = rooms.get(message.code)
        if (!room) return error('房间不存在或已关闭。')
        if (room.members.size === 2) return error('房间已有两台设备。')
        enter(client, room)
        return
      }
      case 'leave':
        leave(client)
        send(client, { type: 'left' })
        return
      case 'signal': {
        const room = client.room
        if (!room?.session || message.session !== room.session) return
        const data = readSignal(message)
        if (!data) return
        for (const peer of room.members) {
          if (peer !== client) send(peer, { type: 'signal', session: room.session, kind: message.kind, data })
        }
      }
    }
  }

  wss.on('connection', (client) => {
    let heartbeat = true
    let windowStart = Date.now()
    let received = 0
    client.on('pong', () => { heartbeat = true })
    client.on('error', () => client.terminate())
    client.on('close', () => leave(client))
    client.on('message', (raw, isBinary) => {
      if (isBinary) return client.close(1003, 'Signaling accepts JSON text only')
      if (Date.now() - windowStart >= 10_000) {
        windowStart = Date.now()
        received = 0
      }
      if (++received > trafficLimit) return client.close(1008, 'Too many messages')
      let message
      try {
        message = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (message && typeof message === 'object') handle(client, message)
    })
    client.checkHeartbeat = () => {
      if (!heartbeat) return client.terminate()
      heartbeat = false
      client.ping()
    }
  })

  const interval = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.checkHeartbeat()
    }
  }, 25_000)
  interval.unref()

  return () => {
    clearInterval(interval)
    server.off('upgrade', upgrade)
    for (const client of wss.clients) client.terminate()
    wss.close()
  }
}
