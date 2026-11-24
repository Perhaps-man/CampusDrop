export const CHUNK_BYTES = 16 * 1024
export const HIGH_WATER = 256 * 1024
export const LOW_WATER = 64 * 1024
export const MAX_FILE = 128 * 1024 * 1024
export const MAX_RECEIVED = 256 * 1024 * 1024
export const MAX_QUEUE = 20

const HEADER_BYTES = 8
const digestPattern = /^[a-f0-9]{64}$/
const isId = (id) => Number.isInteger(id) && id >= 1 && id <= 0xffffffff

export function packChunk(id, sequence, bytes) {
  const frame = new Uint8Array(HEADER_BYTES + bytes.byteLength)
  const header = new DataView(frame.buffer)
  header.setUint32(0, id)
  header.setUint32(4, sequence)
  frame.set(bytes, HEADER_BYTES)
  return frame.buffer
}

export function unpackChunk(frame) {
  if (frame.byteLength <= HEADER_BYTES || frame.byteLength > HEADER_BYTES + CHUNK_BYTES) return null
  const header = new DataView(frame)
  return {
    id: header.getUint32(0),
    sequence: header.getUint32(4),
    bytes: new Uint8Array(frame, HEADER_BYTES),
  }
}

export function cleanName(name) {
  return name.replace(/[\/\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '_').trim().slice(0, 240) || 'download'
}

export function parseControl(text) {
  if (text.length > 2048) return null
  let message
  try {
    message = JSON.parse(text)
  } catch {
    return null
  }
  if (!message || !isId(message.id)) return null
  switch (message.type) {
    case 'meta':
      if (typeof message.name !== 'string' || typeof message.mime !== 'string'
        || message.mime.length > 160 || !Number.isSafeInteger(message.size)
        || message.size < 0 || message.size > MAX_FILE) return null
      return { ...message, name: cleanName(message.name) }
    case 'end':
    case 'ack':
      return typeof message.digest === 'string' && digestPattern.test(message.digest) ? message : null
    case 'cancel':
      return message.direction === 'send' || message.direction === 'receive' ? message : null
    case 'accept':
    case 'reject':
      return message
    default:
      return null
  }
}

export function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
