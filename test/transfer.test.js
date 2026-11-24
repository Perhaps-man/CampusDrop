import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { createTransfers } from '../src/network/transfer.js'

class LocalChannel extends EventTarget {
  readyState = 'open'
  bufferedAmount = 0
  messages = []

  send(data) {
    this.messages.push(data)
  }

  deliver(data) {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }

  close() {
    this.readyState = 'closed'
  }
}

test('a mismatched SHA-256 yields neither a download nor an ACK', () => {
  let rows = []
  const channel = new LocalChannel()
  const transfers = createTransfers({
    onRows: (value) => { rows = value },
    onMetrics() {},
    log() {},
    onError: assert.fail,
  })
  try {
    transfers.attach(channel)
    channel.deliver(JSON.stringify({ type: 'meta', id: 1, name: 'empty.txt', mime: 'text/plain', size: 0 }))
    transfers.decide(rows[0].key, true)
    channel.deliver(JSON.stringify({ type: 'end', id: 1, digest: '0'.repeat(64) }))
    assert.equal(rows[0].status, 'failed')
    assert.equal(rows[0].url, undefined)
    assert.deepEqual(channel.messages.map((message) => JSON.parse(message).type), ['accept', 'cancel'])
  } finally {
    transfers.detach()
  }
})

test('cancelling a sender waiting for bufferedamountlow releases its queue', async () => {
  let rows = []
  const channel = new LocalChannel()
  const transfers = createTransfers({
    onRows: (value) => { rows = value },
    onMetrics() {},
    log() {},
    onError: assert.fail,
  })
  try {
    transfers.attach(channel)
    transfers.add([new File(['hello'], 'first.txt'), new File(['again'], 'second.txt')], 0)
    channel.bufferedAmount = 1 << 20
    channel.deliver(JSON.stringify({ type: 'accept', id: 1 }))
    await setImmediate()
    assert.equal(rows[0].status, 'sending')
    transfers.cancel(rows[0].key)
    await setImmediate()
    assert.deepEqual(rows.map(({ status }) => status), ['cancelled', 'offered'])
    assert.deepEqual(channel.messages.map((message) => JSON.parse(message).type), ['meta', 'cancel', 'meta'])
  } finally {
    transfers.detach()
  }
})
