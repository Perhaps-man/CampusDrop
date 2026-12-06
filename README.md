# CampusDrop

CampusDrop 是计算机网络课程设计项目。两台设备在浏览器中加入同一临时房间，通过 WebRTC DataChannel 互传文件。页面显示真实的信令事件、ICE 路径和传输指标，方便在演示时说明连接如何建立、文件如何分块，以及接收端怎样确认内容完整。

## 运行

需要 Node.js 22.12 或更新版本。

```sh
npm ci
npm run dev
```

打开 `http://localhost:5173`。在第一个窗口创建房间，在第二个窗口输入房间码或打开邀请链接。双方显示「已连接」后，从任一端选择文件，在另一端接受并下载。展开「连接诊断」可以发送 4 MiB 样例、设置限速和查看协议事件。

生产构建用 `npm run build`，构建后用 `npm start` 启动。可用 `npm test` 运行协议和传输测试。

在同一局域网用两台设备演示时，用服务主机的局域网地址替换 `localhost`，例如 `http://192.168.1.20:5173`。主机需要允许访问对应端口，校园网的客户端隔离也可能阻止直连。macOS 如果弹出本地网络权限提示，允许浏览器访问后再重新加入房间；展开「连接诊断」，在「ICE」筛选项查看候选收集结果。HTTPS 可通过反向代理或 `TLS_KEY`、`TLS_CERT` 环境变量启用。反向代理需转发 WebSocket Upgrade 并保留客户端访问的 Host。

## 数据如何流动

```mermaid
flowchart LR
    A[浏览器 A] <-->|"房间 / SDP / ICE · WebSocket"| S[Node.js 信令服务]
    B[浏览器 B] <-->|"房间 / SDP / ICE · WebSocket"| S
    A <-->|"文件元数据 / 分块 / SHA-256 / ACK"| B
```

- **信令**。Node.js 和 `ws` 管理两人房间，交换 SDP Offer、Answer 和 ICE 候选。双方会话采用独立 ID，对端离开后会清理旧会话。
- **连接**。浏览器通过原生 `RTCPeerConnection` 协商可靠、有序的 DataChannel。连接诊断用 WebRTC `getStats()` 读取选中的候选对和可用的往返延迟。
- **文件**。应用层先发送文件元数据，由对方接受后再发送二进制块。双方边传边计算 SHA-256。接收端核对字节数和摘要后开放下载，并返回 ACK。
- **流量控制**。发送缓冲超过 256 KiB 时暂停，下降至 64 KiB 时继续。发送限速用于在现场稳定重现进度观察和取消操作。
- **演示边界**。每房两端，每端可同时收发各一个文件，发送队列最多 20 个，单文件最多 128 MiB。已验收的接收文件保留在页面内存中，清除历史或关闭页面会释放下载缓存。

默认 ICE 配置为空，可在无公网依赖的同机双窗口和允许端点互通的局域网中演示。跨网环境可用 `ICE_SERVERS_JSON` 注入自己可访问的 STUN/TURN 服务。需要 TURN 中继时，浏览器会使用 TURN 服务做数据路径，Node.js 信令服务仍只交换信令。

```sh
ICE_SERVERS_JSON='[{"urls":"stun:stun.example.edu:3478"},{"urls":"turn:turn.example.edu:3478","username":"demo","credential":"demo-secret"}]' npm start
```

以上域名和凭据为占位值。ICE 配置会下发给浏览器，供课堂使用的 TURN 凭据应限制使用范围和有效期。要强制观察 TURN 路径，可在配置可用 TURN 服务的同时设置 `ICE_TRANSPORT_POLICY=relay`，重新启动服务再建房。

## 答辩与开源来源

- [答辩演示脚本、单机 TURN 与协议说明](docs/course-demo.md)
- [开源来源、复用范围与许可证](docs/attribution.md)
