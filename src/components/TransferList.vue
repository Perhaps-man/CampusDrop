<script setup>
import { ArrowDownToLine, ArrowUpFromLine, Download, Trash2, X } from '@lucide/vue'
import { formatBytes } from '../format.js'

defineProps({ rows: { type: Array, required: true } })
defineEmits(['decide', 'cancel', 'clear'])

const labels = {
  queued: '排队中', offered: '等待确认', sending: '发送中', receiving: '接收中',
  confirming: '等待校验', done: 'SHA-256 通过', rejected: '已拒绝',
  cancelled: '已取消', failed: '失败',
}

function percent(row) {
  if (row.status === 'done' || row.status === 'confirming') return 100
  return row.size ? Math.round(row.bytes / row.size * 100) : 0
}
</script>

<template>
  <div v-if="rows.length" class="history">
    <div class="section-heading">
      <h3>传输记录</h3>
      <button class="plain" type="button" @click="$emit('clear')"><Trash2 :size="14" /> 清除历史</button>
    </div>
    <ul class="transfer-list">
      <li v-for="row in rows" :key="row.key" class="transfer-row">
        <div class="transfer-top">
          <div class="file-icon">
            <ArrowUpFromLine v-if="row.direction === 'send'" :size="17" />
            <ArrowDownToLine v-else :size="17" />
          </div>
          <div class="file-name">
            <strong :title="row.name">{{ row.name }}</strong>
            <small>{{ row.direction === 'send' ? '发送' : '接收' }} · {{ formatBytes(row.size) }}<template v-if="row.mime"> · {{ row.mime }}</template></small>
          </div>
          <span class="file-status" :class="row.status">{{ labels[row.status] }}</span>
        </div>
        <div v-if="['sending', 'receiving', 'confirming', 'done'].includes(row.status)" class="progress-line">
          <progress :value="percent(row)" max="100" :aria-label="`${row.name} 的传输进度`" />
          <span>{{ percent(row) }}%</span>
        </div>
        <code v-if="row.status === 'done'" class="digest" :title="row.digest">SHA-256 {{ row.digest }}</code>
        <p v-if="row.detail" class="file-detail">{{ row.detail }}</p>
        <div v-if="row.status === 'offered' && row.direction === 'receive'" class="file-actions">
          <button class="button secondary small" type="button" @click="$emit('decide', row.key, false)">拒绝</button>
          <button class="button primary small" type="button" @click="$emit('decide', row.key, true)">接受</button>
        </div>
        <div v-else-if="['queued', 'offered', 'sending', 'receiving', 'confirming'].includes(row.status)" class="file-actions">
          <button class="plain" type="button" @click="$emit('cancel', row.key)"><X :size="15" /> 取消</button>
        </div>
        <div v-else-if="row.url" class="file-actions">
          <a class="button secondary small" :href="row.url" :download="row.name"><Download :size="15" /> 下载文件</a>
        </div>
      </li>
    </ul>
  </div>
</template>
