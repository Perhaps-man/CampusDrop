<script setup>
import { computed, onUnmounted, ref } from 'vue'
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
  waiting: '等待对方加入', negotiating: '正在连接', open: '已连接',
  interrupted: '连接中断', failed: '连接失败',
}[stage.value]))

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
onUnmounted(() => clearTimeout(clipboardTimer))
</script>

<template>
  <main class="layout">
    <header class="app-header">
      <h1>CampusDrop</h1>
    </header>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <section class="room" aria-label="传输房间">
      <div v-if="room" class="room-details">
        <div>
          <span class="field-label">房间码</span>
          <strong class="room-code" data-testid="room-code">{{ room }}</strong>
          <p class="room-state" :class="stage" aria-live="polite">{{ stageText }}</p>
        </div>
        <div class="room-actions">
          <button class="button" type="button" @click="copy(room, '房间码')">{{ copied === '房间码' ? '已复制' : '复制房间码' }}</button>
          <button class="button" type="button" @click="copyInvite">{{ copied === '邀请链接' ? '已复制' : '复制邀请链接' }}</button>
          <button class="text-button" type="button" :disabled="busy" @click="leave">离开房间</button>
        </div>
      </div>
      <div v-else class="room-controls">
        <form class="join-form" @submit.prevent="validCode && join(code)">
          <label class="field-label" for="room-code">房间码</label>
          <div class="join-controls">
            <input id="room-code" :value="code" type="text" maxlength="6" autocomplete="off" spellcheck="false" placeholder="6 位房间码" @input="updateCode">
            <button class="button" type="submit" :disabled="!validCode || busy">加入</button>
          </div>
        </form>
        <button class="button primary" type="button" :disabled="busy" @click="create">创建房间</button>
      </div>
    </section>

    <div v-if="connected" class="dropzone" :class="{ dragging }" @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="dropFiles">
      <button class="button primary" type="button" @click="fileInput.click()">选择文件</button>
      <span>或拖到这里</span>
      <input ref="fileInput" type="file" multiple hidden @change="selectFiles">
    </div>

    <TransferList :rows="rows" @decide="decide" @cancel="cancel" @clear="clearHistory" />

    <Diagnostics :path="path" :metrics="metrics" :events="events" :stage="stage" :signaling="signaling" :role="role" @clear="clearEvents">
      <div class="demo-controls">
        <label class="rate-control">发送限速
          <select v-model="rate">
            <option :value="0">不限速</option>
            <option :value="2097152">2 MiB/s</option>
            <option :value="262144">256 KiB/s</option>
          </select>
        </label>
        <button class="button" type="button" :disabled="!connected" @click="addFiles([makeSample()])">发送 4 MiB 样例</button>
      </div>
    </Diagnostics>
  </main>
</template>
