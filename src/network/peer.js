function candidateType(candidate) {
  return candidate.type || candidate.candidate.match(/\btyp (\w+)/)?.[1] || 'unknown'
}

function selectedPath(stats) {
  const transport = [...stats.values()].find((report) => report.type === 'transport' && report.selectedCandidatePairId)
  const pair = transport
    ? stats.get(transport.selectedCandidatePairId)
    : [...stats.values()].find((report) => report.type === 'candidate-pair' && report.nominated && report.state === 'succeeded')
  if (!pair) return null
  const local = stats.get(pair.localCandidateId)
  const remote = stats.get(pair.remoteCandidateId)
  return {
    local: local?.candidateType,
    remote: remote?.candidateType,
    protocol: local?.protocol,
    relayProtocol: local?.relayProtocol,
    rtt: pair.currentRoundTripTime,
  }
}

export function connectPeer({ initiator, iceServers, iceTransportPolicy, send, onChannel, onState, onPath, log, onError }) {
  const peer = new RTCPeerConnection({ iceServers, iceTransportPolicy })
  let stopped = false
  let candidates = []
  let signaling = Promise.resolve()
  let sampling = false
  let localCandidates = 0
  let remoteCandidates = 0
  let localIceComplete = false
  let remoteIceComplete = false

  function sendDescription(description) {
    send(description.type, description.toJSON())
    log('signal', `发送 SDP ${description.type === 'offer' ? 'Offer' : 'Answer'}`)
  }

  async function applySignal(kind, data) {
    if (kind === 'ice') {
      if (data.candidate) {
        remoteCandidates++
        log('ice', `收到候选 ${candidateType(data)}`)
      } else {
        remoteIceComplete = true
        log('ice', `对端候选收集结束 · ${remoteCandidates} 个`)
      }
      if (!peer.remoteDescription) candidates.push(data)
      else await peer.addIceCandidate(data)
      return
    }
    await peer.setRemoteDescription(data)
    if (stopped) return
    log('signal', `收到 SDP ${kind === 'offer' ? 'Offer' : 'Answer'}`)
    for (const candidate of candidates) await peer.addIceCandidate(candidate)
    candidates = []
    if (kind === 'offer' && !stopped) {
      await peer.setLocalDescription(await peer.createAnswer())
      if (!stopped) sendDescription(peer.localDescription)
    }
  }

  peer.addEventListener('icecandidate', ({ candidate }) => {
    if (stopped) return
    if (candidate?.candidate) {
      localCandidates++
      send('ice', candidate.toJSON())
      log('ice', `发送候选 ${candidateType(candidate)}`)
      return
    }
    if (localIceComplete) return
    localIceComplete = true
    send('ice', candidate?.toJSON() ?? { candidate: '' })
  })
  peer.addEventListener('icegatheringstatechange', () => {
    if (stopped || peer.iceGatheringState !== 'complete') return
    log('ice', localCandidates
      ? `本机候选收集结束 · ${localCandidates} 个`
      : '本机候选收集结束 · 0 个，检查本地网络权限或 ICE 服务配置')
  })
  peer.addEventListener('icecandidateerror', ({ errorCode }) => {
    if (!stopped) log('ice', `ICE 服务请求异常 · ${errorCode}`)
  })
  peer.addEventListener('iceconnectionstatechange', () => {
    if (!stopped) log('ice', `ICE 状态 · ${peer.iceConnectionState}`)
  })
  peer.addEventListener('connectionstatechange', () => {
    if (!stopped) onState(peer.connectionState)
  })
  peer.addEventListener('datachannel', ({ channel }) => {
    if (!stopped) onChannel(channel)
  })

  if (initiator) {
    onChannel(peer.createDataChannel('campusdrop-v1', { ordered: true }))
    signaling = (async () => {
      await peer.setLocalDescription(await peer.createOffer())
      if (!stopped) sendDescription(peer.localDescription)
    })().catch(fail)
  }

  function fail(error) {
    if (!stopped) onError(error)
  }

  const poll = setInterval(async () => {
    if (stopped || sampling || peer.connectionState !== 'connected') return
    sampling = true
    try {
      const path = selectedPath(await peer.getStats())
      if (!stopped && path) onPath(path)
    } catch (error) {
      if (!stopped && peer.connectionState === 'connected') {
        log('ice', `连接统计读取失败 · ${error.message}`)
        clearInterval(poll)
      }
    } finally {
      sampling = false
    }
  }, 750)

  return {
    iceFailure() {
      if (!peer.remoteDescription) return '未收到对端的连接描述。请确认两端仍在同一房间。'
      if (localIceComplete && localCandidates === 0) {
        return '本机没有收集到 ICE 候选。请检查浏览器的网络权限，或换一个网络再试。'
      }
      if (remoteIceComplete && remoteCandidates === 0) {
        return '对端没有收集到 ICE 候选。请让对端检查浏览器的网络权限，或换一个网络再试。'
      }
      return '两端的 ICE 连通性检查没有通过。请检查 Wi-Fi 是否隔离设备，或浏览器是否允许访问本地网络。'
    },
    get messageLimit() {
      return peer.sctp?.maxMessageSize || Infinity
    },
    receive(kind, data) {
      signaling = signaling.then(() => {
        if (!stopped) return applySignal(kind, data)
      }).catch(fail)
    },
    close() {
      stopped = true
      clearInterval(poll)
      candidates = []
      peer.close()
    },
  }
}
