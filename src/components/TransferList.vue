<script setup>
import { formatBytes } from '../format.js'

defineProps({ rows: { type: Array, required: true } })
defineEmits(['decide', 'cancel', 'clear'])

const labels = {
  queued: '排队中', offered: '等待确认', sending: '发送中', receiving: '接收中',
  confirming: '等待校验', rejected: '已拒绝', cancelled: '已取消', failed: '失败',
}
const inProgress = ['sending', 'receiving', 'confirming']

function percent(row) {
  if (row.status === 'confirming') return 100
  return row.size ? Math.round(row.bytes / row.size * 100) : 0
}
</script>

<template>
  <section v-if="rows.length" class="history" aria-labelledby="history-title">
    <div class="section-heading">
      <h2 id="history-title">传输记录</h2>
      <button class="text-button" type="button" @click="$emit('clear')">清除历史</button>
    </div>
    <ul class="transfer-list">
      <li v-for="row in rows" :key="row.key" class="transfer-row">
        <div class="transfer-top">
          <div class="file-name">
            <strong>{{ row.name }}</strong>
            <small>{{ row.direction === 'send' ? '发送' : '接收' }} · {{ formatBytes(row.size) }}</small>
          </div>
          <div class="file-actions">
            <span v-if="row.status !== 'done'" class="file-status" :class="row.status">{{ labels[row.status] }}</span>
            <template v-if="row.status === 'offered' && row.direction === 'receive'">
              <button class="button" type="button" @click="$emit('decide', row.key, false)">拒绝</button>
              <button class="button primary" type="button" @click="$emit('decide', row.key, true)">接受</button>
            </template>
            <button v-else-if="row.status === 'queued' || row.status === 'offered' || inProgress.includes(row.status)" class="text-button" type="button" @click="$emit('cancel', row.key)">取消</button>
            <a v-else-if="row.url" class="button" :href="row.url" :download="row.name">下载文件</a>
          </div>
        </div>
        <div v-if="inProgress.includes(row.status)" class="progress-line">
          <progress :value="percent(row)" max="100" :aria-label="`${row.name} 的传输进度`" />
          <span>{{ percent(row) }}%</span>
        </div>
        <details v-if="row.status === 'done'" class="integrity">
          <summary>SHA-256 通过</summary>
          <code class="digest">{{ row.digest }}</code>
        </details>
        <p v-if="row.detail" class="file-detail">{{ row.detail }}</p>
      </li>
    </ul>
  </section>
</template>
