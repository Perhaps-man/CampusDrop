const units = ['B', 'KiB', 'MiB', 'GiB']

export function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const index = Math.min(Math.max(0, Math.floor(Math.log(bytes) / Math.log(1024))), units.length - 1)
  const value = bytes / (1024 ** index)
  return `${index === 0 ? Math.round(value) : value.toFixed(value < 10 ? 2 : 1)} ${units[index]}`
}

export function formatTime(value) {
  return value.toLocaleTimeString('zh-CN', { hour12: false })
}

export function makeSample() {
  const bytes = new Uint8Array(4 * 1024 * 1024)
  for (let index = 0; index < bytes.length; index++) bytes[index] = (index * 31 + 17) & 255
  return new File([bytes], 'campusdrop-sample-4MiB.bin', { type: 'application/octet-stream' })
}
