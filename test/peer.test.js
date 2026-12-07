import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { connectPeer } from '../src/network/peer.js'

test('ICE forwards the end-of-candidates marker and applies it after the remote SDP', async (t) => {
  class FakePeer extends EventTarget {
    added = []

    async setRemoteDescription(description) {
      this.remoteDescription = description
    }

    async setLocalDescription(description) {
      this.localDescription = { ...description, toJSON: () => description }
    }

    async createAnswer() {
      return { type: 'answer', sdp: 'answer' }
    }

    async addIceCandidate(candidate) {
      this.added.push(candidate)
    }

    close() {}
  }
  let rtc
  const original = Object.getOwnPropertyDescriptor(globalThis, 'RTCPeerConnection')
  Object.defineProperty(globalThis, 'RTCPeerConnection', {
    configurable: true,
    value: class extends FakePeer {
      constructor() {
        super()
        rtc = this
      }
    },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'RTCPeerConnection', original)
    else delete globalThis.RTCPeerConnection
  })
  const sent = []
  const client = connectPeer({
    initiator: false,
    iceServers: [],
    send: (kind, data) => sent.push([kind, data]),
    onChannel() {},
    onState() {},
    onPath() {},
    log() {},
    onError: assert.fail,
  })
  t.after(() => client.close())

  client.receive('ice', { candidate: '' })
  client.receive('offer', { type: 'offer', sdp: 'offer' })
  await setImmediate()
  assert.deepEqual(rtc.added, [{ candidate: '' }])

  rtc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: null }))
  rtc.dispatchEvent(Object.assign(new Event('icecandidate'), { candidate: null }))
  assert.deepEqual(sent, [
    ['answer', { type: 'answer', sdp: 'answer' }],
    ['ice', { candidate: '' }],
  ])
  assert.match(client.iceFailure(), /本机没有收集到 ICE 候选/)
})
