/*
 * File slicing and Blob reassembly adapted from WebRTC Samples, copyright
 * (c) 2015 The WebRTC project authors. See docs/licenses/webrtc-samples-BSD-3-Clause.txt.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { delay, waitForDrain } from './flow.js'
import {
  CHUNK_BYTES, HIGH_WATER, LOW_WATER, MAX_FILE, MAX_RECEIVED, MAX_QUEUE,
  cleanName, hex, packChunk, parseControl, unpackChunk,
} from './protocol.js'

const activeStates = new Set(['queued', 'offered', 'sending', 'receiving', 'confirming'])
const DECISION_MS = 45_000
const TRANSFER_MS = 25_000

export function createTransfers({ onRows, onMetrics, log, onError }) {
  let channel
  let outgoing
  let incoming
  let nextId = 0
  let nextRow = 0
  let lastRender = 0
  let lastMetrics
  let metrics
  const rows = []
  const queue = []
  resetMetrics()

  function resetMetrics() {
    metrics = { sent: 0, received: 0, waits: 0, peak: 0, rate: 0, buffered: 0 }
    lastMetrics = { bytes: 0, time: performance.now() }
    onMetrics({ ...metrics })
  }

  function render(force = false) {
    const now = performance.now()
    if (!force && now - lastRender < 120) return
    lastRender = now
    onRows(rows.map((row) => ({ ...row })))
  }

  function tick() {
    const now = performance.now()
    const total = metrics.sent + metrics.received
    metrics.rate = (total - lastMetrics.bytes) * 1000 / (now - lastMetrics.time)
    metrics.buffered = channel?.bufferedAmount || 0
    lastMetrics = { bytes: total, time: now }
    onMetrics({ ...metrics })
  }

  function send(message) {
    if (channel?.readyState !== 'open') throw new Error('数据通道未开启')
    channel.send(JSON.stringify(message))
  }

  function newRow(direction, { name, size, mime }, status) {
    while (rows.length >= 80) {
      const first = rows.findIndex((row) => !activeStates.has(row.status) && !row.url)
      if (first === -1) break
      rows.splice(first, 1)
    }
    const row = { key: ++nextRow, direction, name, size, mime, status, bytes: 0 }
    rows.push(row)
    return row
  }

  function setDeadline(transfer, milliseconds, callback) {
    clearTimeout(transfer.timer)
    transfer.timer = setTimeout(callback, milliseconds)
  }

  function finish(transfer, status, detail) {
    const isOutgoing = outgoing === transfer
    if (!isOutgoing && incoming !== transfer) return
    clearTimeout(transfer.timer)
    transfer.controller?.abort()
    transfer.row.status = status
    transfer.row.detail = detail
    if (isOutgoing) {
      outgoing = undefined
      queueMicrotask(startNext)
    } else {
      incoming = undefined
      transfer.chunks.length = 0
    }
    render(true)
  }

  function abortTransfer(transfer, status, detail) {
    try {
      send({ type: 'cancel', id: transfer.id, direction: transfer.row.direction })
    } catch (error) {
      log('transfer', `取消消息未送达 · ${error.message}`)
    }
    log('transfer', detail)
    finish(transfer, status, detail)
  }

  function startNext() {
    if (outgoing || channel?.readyState !== 'open' || !queue.length) return
    const transfer = queue.shift()
    outgoing = transfer
    transfer.id = ++nextId
    const { name, size, mime } = transfer.row
    transfer.row.status = 'offered'
    try {
      send({ type: 'meta', id: transfer.id, name, size, mime })
      log('transfer', `发送文件提议 #${transfer.id} · ${size.toLocaleString()} B`)
      setDeadline(transfer, DECISION_MS, () => abortTransfer(transfer, 'failed', '等待接收方确认超时'))
      render(true)
    } catch (error) {
      finish(transfer, 'failed', error.message)
    }
  }

  async function sendFile(transfer) {
    clearTimeout(transfer.timer)
    const { file, row, id, rate } = transfer
    const signal = transfer.controller.signal
    const activeChannel = channel
    const payloadSize = Math.min(CHUNK_BYTES, transfer.messageLimit - 8)
    const digest = sha256.create()
    const started = performance.now()
    row.status = 'sending'
    render(true)
    log('transfer', `开始发送 #${id} · 分块 ${payloadSize.toLocaleString()} B`)
    if (payloadSize <= 0) throw new Error('数据通道的消息大小不足以传输文件')

    for (let offset = 0, sequence = 0; offset < file.size; sequence++) {
      signal.throwIfAborted()
      const chunk = new Uint8Array(await file.slice(offset, offset + payloadSize).arrayBuffer())
      if (rate) await delay((offset + chunk.length) * 1000 / rate - (performance.now() - started), signal)
      signal.throwIfAborted()
      if (activeChannel.bufferedAmount > HIGH_WATER) {
        if (++metrics.waits === 1) log('transfer', '发送缓冲超过高水位，等待 bufferedamountlow')
        await waitForDrain(activeChannel, signal)
      }
      signal.throwIfAborted()
      activeChannel.send(packChunk(id, sequence, chunk))
      digest.update(chunk)
      offset += chunk.length
      row.bytes = offset
      metrics.sent += chunk.length
      metrics.peak = Math.max(metrics.peak, activeChannel.bufferedAmount)
      render()
    }
    signal.throwIfAborted()
    row.digest = hex(digest.digest())
    row.status = 'confirming'
    send({ type: 'end', id, digest: row.digest })
    setDeadline(transfer, TRANSFER_MS, () => abortTransfer(transfer, 'failed', '等待完整性确认超时'))
    render(true)
  }

  function offer(message) {
    const stored = rows.reduce((bytes, row) => bytes + (row.url ? row.size : 0), 0)
    if (incoming || stored + message.size > MAX_RECEIVED
      || rows.filter((row) => row.url).length >= 40) {
      send({ type: 'reject', id: message.id })
      log('transfer', '自动拒绝文件 · 有待处理的文件或下载缓存已满')
      return
    }
    const row = newRow('receive', message, 'offered')
    const transfer = { id: message.id, row, chunks: [], sequence: 0 }
    incoming = transfer
    setDeadline(transfer, DECISION_MS, () => abortTransfer(transfer, 'failed', '接收确认超时'))
    log('transfer', `收到文件提议 #${message.id} · ${message.size.toLocaleString()} B`)
    render(true)
  }

  function receiveChunk(frame) {
    const chunk = unpackChunk(frame)
    const transfer = incoming
    if (!transfer || !chunk || transfer.id !== chunk.id || transfer.row.status !== 'receiving') return
    const { row, chunks } = transfer
    if (chunk.sequence !== transfer.sequence || row.bytes + chunk.bytes.length > row.size) {
      abortTransfer(transfer, 'failed', '文件分块序号或长度有误')
      return
    }
    transfer.sequence++
    chunks.push(chunk.bytes)
    transfer.digest.update(chunk.bytes)
    row.bytes += chunk.bytes.length
    metrics.received += chunk.bytes.length
    setDeadline(transfer, TRANSFER_MS, () => abortTransfer(transfer, 'failed', '等待文件数据超时'))
    render()
  }

  function completeReceive(message) {
    const transfer = incoming
    if (!transfer || transfer.id !== message.id || transfer.row.status !== 'receiving') return
    const { row, chunks } = transfer
    const digest = hex(transfer.digest.digest())
    if (row.bytes !== row.size || digest !== message.digest) {
      abortTransfer(transfer, 'failed', '文件长度或 SHA-256 校验失败')
      return
    }
    row.digest = digest
    row.url = URL.createObjectURL(new Blob(chunks, { type: 'application/octet-stream' }))
    try {
      send({ type: 'ack', id: message.id, digest })
    } catch (error) {
      log('transfer', `文件已验收，ACK 未送达 · ${error.message}`)
    }
    log('transfer', `SHA-256 校验通过 #${message.id} · 返回 ACK`)
    finish(transfer, 'done')
  }

  function receiveControl(message) {
    const { id, type } = message
    if (type === 'meta') return offer(message)
    if (type === 'end') return completeReceive(message)
    if (type === 'cancel') {
      const transfer = message.direction === 'send' ? incoming : outgoing
      if (transfer?.id === id) {
        log('transfer', `对方取消传输 #${id}`)
        finish(transfer, 'cancelled', '对方取消了传输')
      }
      return
    }
    const transfer = outgoing
    if (transfer?.id !== id) return
    if (type === 'accept' && transfer.row.status === 'offered') {
      log('transfer', `对方接受文件 #${id}`)
      sendFile(transfer).catch((error) => {
        if (outgoing === transfer) abortTransfer(transfer, 'failed', error.message)
      })
    } else if (type === 'reject' && transfer.row.status === 'offered') {
      log('transfer', `对方拒绝文件 #${id}`)
      finish(transfer, 'rejected', '对方拒绝接收或下载缓存已满')
    } else if (type === 'ack' && transfer.row.status === 'confirming') {
      if (message.digest !== transfer.row.digest) {
        abortTransfer(transfer, 'failed', '对端确认中的 SHA-256 不匹配')
        return
      }
      log('transfer', `收到完整性 ACK #${id}`)
      finish(transfer, 'done')
    }
  }

  function detach() {
    const current = channel
    channel = undefined
    current?.close()
    if (outgoing) finish(outgoing, 'failed', '连接已结束')
    if (incoming) finish(incoming, 'failed', '连接已结束')
    for (const { row } of queue.splice(0)) {
      row.status = 'cancelled'
      row.detail = '连接已结束'
    }
    render(true)
  }

  return {
    attach(nextChannel) {
      detach()
      resetMetrics()
      channel = nextChannel
      channel.binaryType = 'arraybuffer'
      channel.bufferedAmountLowThreshold = LOW_WATER
      channel.addEventListener('message', ({ data }) => {
        if (channel !== nextChannel) return
        try {
          if (data instanceof ArrayBuffer) receiveChunk(data)
          else if (typeof data === 'string') {
            const message = parseControl(data)
            if (message) receiveControl(message)
            else log('transfer', '忽略无效的控制消息')
          }
        } catch (error) {
          onError(`处理传输消息失败 · ${error.message}`)
        }
      })
    },
    add(files, rate, messageLimit = Infinity) {
      if (channel?.readyState !== 'open') return
      const oversize = files.filter((file) => file.size > MAX_FILE)
      const valid = files.filter((file) => file.size <= MAX_FILE)
      const remaining = MAX_QUEUE - queue.length - Number(Boolean(outgoing))
      for (const file of valid.slice(0, remaining)) {
        const row = newRow('send', { name: cleanName(file.name), size: file.size, mime: file.type.slice(0, 160) }, 'queued')
        queue.push({ file, row, rate, messageLimit, controller: new AbortController() })
      }
      if (oversize.length) onError(`${oversize.length} 个文件超过 128 MiB 上限。`)
      if (valid.length > remaining) onError('待发送队列已满，最多 20 个文件。')
      render(true)
      startNext()
    },
    decide(key, accept) {
      const transfer = incoming
      if (!transfer || transfer.row.key !== key || transfer.row.status !== 'offered') return
      try {
        send({ type: accept ? 'accept' : 'reject', id: transfer.id })
        if (!accept) {
          log('transfer', `拒绝文件 #${transfer.id}`)
          finish(transfer, 'rejected')
          return
        }
        transfer.digest = sha256.create()
        transfer.row.status = 'receiving'
        log('transfer', `接受文件 #${transfer.id}`)
        setDeadline(transfer, TRANSFER_MS, () => abortTransfer(transfer, 'failed', '等待文件数据超时'))
        render(true)
      } catch (error) {
        finish(transfer, 'failed', error.message)
      }
    },
    cancel(key) {
      const transfer = [outgoing, incoming].find((entry) => entry?.row.key === key)
      if (transfer) {
        abortTransfer(transfer, 'cancelled', `本机取消传输 #${transfer.id}`)
        return
      }
      const index = queue.findIndex(({ row }) => row.key === key)
      if (index === -1) return
      queue.splice(index, 1)[0].row.status = 'cancelled'
      render(true)
    },
    clearHistory() {
      for (let index = rows.length - 1; index >= 0; index--) {
        if (activeStates.has(rows[index].status)) continue
        if (rows[index].url) URL.revokeObjectURL(rows[index].url)
        rows.splice(index, 1)
      }
      render(true)
    },
    tick,
    detach,
  }
}
