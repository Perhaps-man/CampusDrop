# 开源来源

| 上游 | 许可证 | 本项目的使用方式 |
| --- | --- | --- |
| [WebRTC Samples · Transfer a file](https://github.com/webrtc/samples/blob/6bd116932df29815b39ebcbba3415366a6202662/src/content/datachannel/filetransfer/js/main.js) | [BSD-3-Clause](licenses/webrtc-samples-BSD-3-Clause.txt) | 改写按字节切片读取和在接收端重组 Blob 的示例。CampusDrop 增加跨浏览器房间、独立协商和完整传输协议。 |
| [simple-peer](https://github.com/feross/simple-peer/blob/f1a492d1999ce727fa87193ebdea20ac89c1fc6d/index.js) | [MIT](https://github.com/feross/simple-peer/blob/f1a492d1999ce727fa87193ebdea20ac89c1fc6d/LICENSE) | 参考 DataChannel 的缓冲阈值和低水位唤醒方式。CampusDrop 用原生 API 实现双水位、取消与超时。 |
| [ws](https://github.com/websockets/ws) | [MIT](https://github.com/websockets/ws/blob/master/LICENSE) | 作为 npm 依赖提供 WebSocket 服务端及心跳原语。房间状态、会话 ID、信令校验和路由在本项目实现。 |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | [MIT](https://github.com/paulmillr/noble-hashes/blob/main/LICENSE) | 作为 npm 依赖提供增量 SHA-256。发送端和接收端分别更新摘要，并通过 `end` 与 `ack` 交换结果。 |
| [Pion TURN · TCP 示例](https://github.com/pion/turn/blob/v5.1.3/examples/turn-server/tcp/main.go) | [MIT](licenses/pion-turn-MIT.txt) | 将示例改为仅监听回环地址、仅向回环地址转发的单机 TURN 服务，用于浏览器中继实验。 |

构建与 UI 依赖包括 Vue、Vite、sirv 和 Lucide，精确版本见 `package-lock.json`。保留上游许可证，课程报告引用时可直接使用上表的固定源码链接及复用范围。
