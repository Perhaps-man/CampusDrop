<script setup>
import { computed, ref } from 'vue'
import { ArrowRight, Beaker, CircleAlert, Copy, DoorOpen, Link2, Plus, UploadCloud } from '@lucide/vue'
import Diagnostics from './components/Diagnostics.vue'
import TransferList from './components/TransferList.vue'
import { useCampus } from './network/useCampus.js'
import { makeSample } from './format.js'

const {
  room, role, stage, signaling, busy, error, path, rows, metrics, events, rate, connected,
  create, join, leave, setError, addFiles, decide, cancel, clearHistory, clearEvents,
} = useCampus()
const code = ref(normalizeCode(new URLSearchParams(location.hash.slice(1)).get('room') || ''))
const fileInput = ref()
const dragging = ref(false)
const copied = ref('')
let clipboardTimer
const validCode = computed(() => /^[2-9A-HJ-NP-Z]{6}$/.test(code.value))

const stageText = computed(() => ({
  idle: '请先进入房间', waiting: '等待另一台设备加入', negotiating: '正在交换信令并建立数据通道',
  open: '数据通道已开启', interrupted: '连接暂时中断', failed: '连接未建立',
}[stage.value]))
const signalText = computed(() => ({ online: '信令在线', connecting: '正在连接信令', offline: '信令离线' }[signaling.value]))

function normalizeCode(value) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
}

function updateCode(event) {
  code.value = normalizeCode(event.target.value)
  event.target.value = code.value
}

async function copy(value, label) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const input = document.createElement('textarea')
    input.value = value
    input.style.position = 'fixed'
    input.style.opacity = '0'
    document.body.append(input)
    input.select()
    const success = document.execCommand('copy')
    input.remove()
    if (!success) {
      setError('复制失败，请手动选中房间码。')
      return
    }
  }
  copied.value = label
  clearTimeout(clipboardTimer)
  clipboardTimer = setTimeout(() => { copied.value = '' }, 1800)
}

function copyInvite() {
  const url = new URL(location.href)
  url.hash = new URLSearchParams({ room: room.value }).toString()
  return copy(url.href, '邀请链接')
}

function selectFiles(event) {
  addFiles(event.target.files)
  event.target.value = ''
}

function dropFiles(event) {
  dragging.value = false
  addFiles(event.dataTransfer.files)
}
</script>

<template>
  <header class="topbar">
    <div class="layout topbar-inner">
      <div class="brand">
        <span class="brand-mark"><Link2 :size="23" :stroke-width="2.6" /></span>
        <span>Campus<span class="brand-accent">Drop</span></span>
      </div>
      <div class="signal-indicator" :class="signaling"><i /> {{ signalText }}</div>
    </div>
  </header>

  <main class="layout">
    <div class="intro">
      <div>
        <h1>校园文件互传</h1>
        <p>通过临时房间连接两台设备，用 WebRTC 发送文件。</p>
      </div>
      <div class="intro-note"><Beaker :size="16" /> 计算机网络课程设计</div>
    </div>

    <p v-if="error" class="error" role="alert"><CircleAlert :size="18" /> {{ error }}</p>

    <div class="workspace">
      <div class="column">
        <section class="panel room-panel" aria-labelledby="room-title">
          <div class="section-heading">
            <h2 id="room-title"><Link2 :size="19" /> 传输房间</h2>
            <span v-if="role" class="role">{{ role }}</span>
          </div>
          <template v-if="room">
            <div class="room-details">
              <div>
                <span class="field-label">房间码</span>
                <strong class="room-code" data-testid="room-code">{{ room }}</strong>
              </div>
              <button class="button secondary" type="button" @click="copy(room, '房间码')"><Copy :size="16" /> {{ copied === '房间码' ? '已复制' : '复制房间码' }}</button>
            </div>
            <p class="room-state" :class="stage" aria-live="polite"><i /> {{ stageText }}</p>
            <div class="room-actions">
              <button class="plain invite" type="button" @click="copyInvite"><Link2 :size="16" /> {{ copied === '邀请链接' ? '已复制' : '复制邀请链接' }}</button>
              <button class="plain" type="button" :disabled="busy" @click="leave"><DoorOpen :size="16" /> 离开房间</button>
            </div>
          </template>
          <div v-else class="room-controls">
            <form class="join-form" @submit.prevent="join(code)">
              <label for="room-code">房间码</label>
              <div>
                <input id="room-code" :value="code" type="text" maxlength="6" autocomplete="off" spellcheck="false" placeholder="输入 6 位房间码" @input="updateCode">
                <button class="button secondary" type="submit" :disabled="!validCode || busy">加入 <ArrowRight :size="16" /></button>
              </div>
            </form>
            <button class="button primary create-button" type="button" :disabled="busy" @click="create"><Plus :size="18" /> 创建房间</button>
          </div>
        </section>

        <section class="panel files-panel" aria-labelledby="files-title">
          <div class="section-heading">
            <h2 id="files-title"><UploadCloud :size="20" /> 文件传输</h2>
            <label class="rate-control">发送限速
              <select v-model="rate">
                <option :value="0">不限速</option>
                <option :value="2097152">2 MiB/s</option>
                <option :value="262144">256 KiB/s</option>
              </select>
            </label>
          </div>
          <div class="dropzone" :class="{ dragging, enabled: connected }" @dragover.prevent="dragging = connected" @dragleave.prevent="dragging = false" @drop.prevent="dropFiles">
            <span class="upload-icon"><UploadCloud :size="24" /></span>
            <strong>{{ connected ? '将文件拖到这里' : stage === 'idle' ? '进入房间后即可传输' : stageText }}</strong>
            <span>支持多文件排队，单文件最多 128 MiB</span>
            <button class="button secondary small" type="button" :disabled="!connected" @click="fileInput.click()">选择文件</button>
            <input ref="fileInput" type="file" multiple hidden @change="selectFiles">
          </div>
          <div class="sample-row">
            <button class="plain" type="button" :disabled="!connected" @click="addFiles([makeSample()])"><Beaker :size="16" /> 发送 4 MiB 样例</button>
          </div>
          <TransferList :rows="rows" @decide="decide" @cancel="cancel" @clear="clearHistory" />
        </section>
      </div>

      <div class="column">
        <Diagnostics :path="path" :metrics="metrics" :events="events" :stage="stage" @clear="clearEvents" />
      </div>
    </div>
  </main>
  <footer class="layout footer"><span>CampusDrop</span><span>WebSocket 信令 · WebRTC DataChannel · SHA-256</span></footer>
</template>
