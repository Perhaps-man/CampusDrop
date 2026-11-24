import assert from 'node:assert/strict'
import test from 'node:test'
import { CHUNK_BYTES, MAX_FILE, packChunk, parseControl, unpackChunk } from '../src/network/protocol.js'

test('binary frames keep big-endian stream ID and sequence separate from payload', () => {
  const frame = packChunk(0x12345678, 513, Uint8Array.of(0, 255, 14))
  assert.deepEqual([...new Uint8Array(frame)], [0x12, 0x34, 0x56, 0x78, 0, 0, 2, 1, 0, 255, 14])
  assert.deepEqual(unpackChunk(frame), { id: 0x12345678, sequence: 513, bytes: Uint8Array.of(0, 255, 14) })
  assert.equal(unpackChunk(new ArrayBuffer(8)), null)
  assert.equal(unpackChunk(new ArrayBuffer(CHUNK_BYTES + 9)), null)
})

test('metadata accepts empty files and bounds receive storage before acceptance', () => {
  const meta = { type: 'meta', id: 1, name: '../片段.bin', mime: '', size: 0 }
  assert.deepEqual(parseControl(JSON.stringify(meta)), { ...meta, name: '.._片段.bin' })
  assert.equal(parseControl(JSON.stringify({ ...meta, size: MAX_FILE + 1 })), null)
  assert.equal(parseControl(JSON.stringify({ ...meta, id: 0 })), null)
  assert.equal(parseControl(JSON.stringify({ ...meta, size: 0.5 })), null)
})
