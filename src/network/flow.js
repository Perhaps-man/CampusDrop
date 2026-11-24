// The high-water / bufferedamountlow pattern is described in simple-peer.
import { HIGH_WATER } from './protocol.js'

export function waitForDrain(channel, signal) {
  signal.throwIfAborted()
  if (channel.bufferedAmount <= HIGH_WATER) return
  return new Promise((resolve, reject) => {
    function finish(error) {
      clearTimeout(timeout)
      channel.removeEventListener('bufferedamountlow', ready)
      channel.removeEventListener('close', closed)
      signal.removeEventListener('abort', aborted)
      if (error) reject(error)
      else resolve()
    }
    const ready = () => finish()
    const closed = () => finish(new Error('数据通道已关闭'))
    const aborted = () => finish(signal.reason)
    const timeout = setTimeout(() => finish(new Error('等待发送缓冲排空超时')), 20_000)
    channel.addEventListener('bufferedamountlow', ready)
    channel.addEventListener('close', closed)
    signal.addEventListener('abort', aborted)
    if (channel.readyState !== 'open') closed()
    else if (channel.bufferedAmount <= channel.bufferedAmountLowThreshold) ready()
  })
}

export function delay(milliseconds, signal) {
  signal.throwIfAborted()
  if (milliseconds <= 0) return
  return new Promise((resolve, reject) => {
    const aborted = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', aborted)
      resolve()
    }, milliseconds)
    signal.addEventListener('abort', aborted, { once: true })
  })
}
