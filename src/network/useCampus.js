import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { connectPeer } from './peer.js'
import { createTransfers } from './transfer.js'

export function useCampus() {
  const room = ref('')
  const role = ref('')
  const signaling = ref('connecting')
  const stage = ref('idle')
  const busy = ref(false)
  const error = ref('')
  const path = shallowRef(null)
  const rows = shallowRef([])
  const metrics = shallowRef({})
  const events = shallowRef([])
  const connected = computed(() => stage.value === 'open')
  const rate = ref(0)
  let socket
  let peer
  let session
  let attempt
  let logIndex = 0
  let clock
  let deadline
  let config

  function log(group, message) {
    events.value = [{ id: ++logIndex, group, message, time: new Date() }, ...events.value].slice(0, 120)
  }

  const transfers = createTransfers({
    onRows: (value) => { rows.value = value },
    onMetrics: (value) => { metrics.value = value },
    log,
    onError: setError,
  })

  function setError(message) {
    error.value = message
  }

  function stopPeer() {
    clearTimeout(deadline)
    const current = peer
    peer = undefined
    session = undefined
    path.value = null
    transfers.detach()
    current?.close()
  }

  function failPeer(message) {
    stopPeer()
    stage.value = 'failed'
    log('ice', message)
    setError(message)
  }

  function send(payload) {
    if (socket?.readyState !== WebSocket.OPEN) throw new Error('信令服务未连接。')
    socket.send(JSON.stringify(payload))
  }

  function beginPeer(message) {
    stopPeer()
    session = message.session
    role.value = message.initiator ? '发起端' : '应答端'
    stage.value = 'negotiating'
    error.value = ''
    const isCurrent = () => session === message.session
    log('room', `对端已加入 · 本机为${role.value}`)
    deadline = setTimeout(() => {
      if (isCurrent()) failPeer(peer?.iceFailure() ?? 'ICE 协商超时。请重新加入房间后重试。')
    }, 25_000)

    config.then(({ iceServers, iceTransportPolicy }) => {
      if (!isCurrent()) return
      peer = connectPeer({
        initiator: message.initiator,
        iceServers,
        iceTransportPolicy,
        send: (kind, data) => {
          if (!isCurrent()) return
          try {
            send({ type: 'signal', session, kind, data })
          } catch (error) {
            failPeer(error.message)
          }
        },
        onChannel: (channel) => {
          transfers.attach(channel)
          const opened = () => {
            if (!isCurrent()) return
            clearTimeout(deadline)
            stage.value = 'open'
            log('ice', 'DataChannel 已开启 · 可靠、有序')
          }
          if (channel.readyState === 'open') opened()
          else channel.addEventListener('open', opened, { once: true })
          channel.addEventListener('close', () => {
            if (isCurrent()) failPeer('数据通道已关闭。请重新加入房间后重试。')
          })
        },
        onState: (state) => {
          if (state === 'failed') failPeer(peer?.iceFailure() ?? 'ICE 连接失败。请重新加入房间后重试。')
          else if (state === 'disconnected' && stage.value === 'open') {
            stage.value = 'interrupted'
            log('ice', '连接暂时中断')
          } else if (state === 'connected' && stage.value === 'interrupted') {
            stage.value = 'open'
            log('ice', '连接已恢复')
          }
        },
        onPath: (value) => {
          if (!path.value || path.value.local !== value.local || path.value.remote !== value.remote
            || path.value.protocol !== value.protocol) {
            log('ice', `选中路径 · ${value.local ?? '?'} ↔ ${value.remote ?? '?'}`)
          }
          path.value = value
        },
        onError: (cause) => failPeer(`协商失败 · ${cause.message}`),
        log,
      })
    }).catch((cause) => {
      if (isCurrent()) failPeer(`初始化连接失败 · ${cause.message}`)
    })
  }

  function onMessage({ data }) {
    const message = JSON.parse(data)
    switch (message.type) {
      case 'room':
        busy.value = false
        room.value = message.code
        role.value = ''
        stage.value = 'waiting'
        log('room', `进入房间 ${message.code}`)
        break
      case 'peer-ready':
        beginPeer(message)
        break
      case 'signal':
        if (message.session === session) peer?.receive(message.kind, message.data)
        break
      case 'peer-left':
        stopPeer()
        error.value = ''
        role.value = ''
        stage.value = 'waiting'
        log('room', '对端离开 · 房间继续开放')
        break
      case 'left':
        stopPeer()
        busy.value = false
        room.value = ''
        role.value = ''
        stage.value = 'idle'
        log('room', '本机已离开房间')
        break
      case 'error':
        busy.value = false
        setError(message.message)
        break
    }
  }

  function ensureSocket() {
    if (socket?.readyState === WebSocket.OPEN) return Promise.resolve()
    if (attempt) return attempt
    signaling.value = 'connecting'
    const url = new URL('/signal', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const current = new WebSocket(url)
    socket = current
    attempt = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => current.close(), 6000)
      current.addEventListener('open', () => {
        clearTimeout(timeout)
        attempt = undefined
        signaling.value = 'online'
        log('signal', 'WebSocket 信令已连接')
        resolve()
      }, { once: true })
      current.addEventListener('message', onMessage)
      current.addEventListener('close', () => {
        clearTimeout(timeout)
        if (socket !== current) return
        socket = undefined
        attempt = undefined
        signaling.value = 'offline'
        busy.value = false
        const inRoom = Boolean(room.value)
        stopPeer()
        room.value = ''
        role.value = ''
        stage.value = 'idle'
        if (inRoom) setError('信令服务连接已断开，房间已退出。')
        log('signal', 'WebSocket 信令已断开')
        reject(new Error('无法连接信令服务，请确认 CampusDrop 服务已启动。'))
      }, { once: true })
    })
    return attempt
  }

  function loadConfig() {
    config = fetch('/api/config', { cache: 'no-store' }).then((response) => {
      if (!response.ok) throw new Error('无法读取 ICE 配置')
      return response.json()
    })
    config.catch(() => { config = undefined })
    return config
  }

  async function enter(type, code) {
    if (busy.value || room.value) return
    if (!window.RTCPeerConnection) {
      setError('浏览器不支持 WebRTC，请使用近期版本的 Chrome、Edge、Firefox 或 Safari。')
      return
    }
    busy.value = true
    error.value = ''
    try {
      await Promise.all([ensureSocket(), config || loadConfig()])
      send({ type, code })
    } catch (cause) {
      busy.value = false
      setError(cause.message)
    }
  }

  function leave() {
    if (busy.value || !room.value) return
    busy.value = true
    error.value = ''
    try {
      send({ type: 'leave' })
    } catch (cause) {
      busy.value = false
      setError(cause.message)
    }
  }

  function addFiles(files) {
    if (!connected.value) return
    error.value = ''
    transfers.add(Array.from(files), Number(rate.value), peer?.messageLimit)
  }

  onMounted(() => {
    loadConfig()
    ensureSocket().catch(({ message }) => setError(message))
    clock = setInterval(transfers.tick, 500)
  })
  onUnmounted(() => {
    clearInterval(clock)
    stopPeer()
    transfers.clearHistory()
    socket?.close()
  })

  return {
    room, role, stage, signaling, busy, error, path, rows, metrics, events, rate, connected,
    create: () => enter('create'),
    join: (code) => enter('join', code),
    leave,
    setError,
    addFiles,
    decide: transfers.decide,
    cancel: transfers.cancel,
    clearHistory: transfers.clearHistory,
    clearEvents: () => { events.value = [] },
  }
}
