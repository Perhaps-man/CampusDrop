<script setup>
import { computed, ref } from 'vue'
import { Activity, ArrowRightLeft, Monitor, Terminal, Trash2, Wifi } from '@lucide/vue'
import { formatBytes, formatTime } from '../format.js'

const props = defineProps({
  path: { type: Object, default: null },
  metrics: { type: Object, required: true },
  events: { type: Array, required: true },
  stage: { type: String, required: true },
})
defineEmits(['clear'])

const tabs = [
  { value: 'all', label: '全部' }, { value: 'room', label: '房间' },
  { value: 'signal', label: '信令' }, { value: 'ice', label: 'ICE' }, { value: 'transfer', label: '传输' },
]
const groupNames = Object.fromEntries(tabs.map(({ value, label }) => [value, label]))
const selected = ref('all')
const visible = computed(() => props.events.filter(({ group }) => selected.value === 'all' || selected.value === group))
const route = computed(() => {
  if (!props.path) return '等待协商'
  if ([props.path.local, props.path.remote].includes('relay')) return 'TURN 中继'
  if (props.path.local && props.path.remote) return '点对点直连'
  return '候选类型未知'
})
const channelState = computed(() => ({
  idle: '未建立', waiting: '未建立', negotiating: '协商中', open: '已开启',
  interrupted: '暂时中断', failed: '已关闭',
}[props.stage]))
</script>

<template>
  <section class="panel diagnostics" aria-labelledby="diagnostics-title">
    <div class="section-heading">
      <h2 id="diagnostics-title"><Activity :size="19" /> 连接诊断</h2>
      <span class="channel-state" :class="{ active: stage === 'open' }"><i /> {{ channelState }}</span>
    </div>
    <div class="connection-path">
      <div><Monitor :size="21" /> 本机</div>
      <div class="path-middle"><span /><ArrowRightLeft :size="16" /><span /></div>
      <div><Monitor :size="21" /> 对端</div>
    </div>
    <div class="route-info">
      <Wifi :size="15" /> <strong>{{ route }}</strong>
      <code v-if="path">{{ path.local ?? '?' }} ↔ {{ path.remote ?? '?' }}<template v-if="path.protocol"> / {{ path.protocol }}</template></code>
      <code v-if="path?.relayProtocol">到 TURN / {{ path.relayProtocol }}</code>
    </div>
    <dl class="metric-grid">
      <div><dt>ICE 往返延迟</dt><dd>{{ path?.rtt == null ? '—' : `${Math.round(path.rtt * 1000)} ms` }}</dd></div>
      <div><dt>实时吞吐</dt><dd>{{ formatBytes(metrics.rate) }}<small>/s</small></dd></div>
      <div><dt>应用层发送</dt><dd>{{ formatBytes(metrics.sent) }}</dd></div>
      <div><dt>应用层接收</dt><dd>{{ formatBytes(metrics.received) }}</dd></div>
      <div><dt>发送缓冲 / 峰值</dt><dd>{{ formatBytes(metrics.buffered) }} / {{ formatBytes(metrics.peak) }}</dd></div>
      <div><dt>背压等待次数</dt><dd>{{ metrics.waits ?? 0 }}</dd></div>
    </dl>
  </section>

  <section class="panel event-panel" aria-labelledby="event-title">
    <div class="section-heading">
      <h2 id="event-title"><Terminal :size="19" /> 协议事件</h2>
      <button type="button" class="plain" aria-label="清空事件" title="清空事件" @click="$emit('clear')"><Trash2 :size="16" /></button>
    </div>
    <div class="event-tabs" aria-label="筛选协议事件">
      <button v-for="tab in tabs" :key="tab.value" type="button" :aria-pressed="selected === tab.value" @click="selected = tab.value">{{ tab.label }}</button>
    </div>
    <ol v-if="visible.length" class="events" tabindex="0" aria-label="最近的协议事件">
      <li v-for="event in visible" :key="event.id">
        <time>{{ formatTime(event.time) }}</time>
        <span class="event-group" :class="event.group">{{ groupNames[event.group] }}</span>
        <span>{{ event.message }}</span>
      </li>
    </ol>
    <p v-else class="event-empty">暂无{{ selected === 'all' ? '' : groupNames[selected] }}事件</p>
  </section>
</template>
