# CampusDrop 答辩演示

提前打开同一个 CampusDrop 地址的两个浏览器窗口，左右并排。左侧创建房间，右侧输入房间码，然后在两端展开「连接诊断」。以下步骤约需五分钟。

| 步骤 | 界面操作 | 展示内容 |
| --- | --- | --- |
| 1 | 创建房间，另一端加入 | 在「信令」筛选项观察 SDP Offer 和 Answer，在「ICE」观察收到的候选与 DataChannel 开启事件。 |
| 2 | 查看连接诊断 | 指出本机与对端的候选类型，例如 `host ↔ host / udp`，说明类型来自当前选中候选对。 |
| 3 | 选择 `2 MiB/s`，发送并接受 4 MiB 样例 | 观察发送和接收进度、吞吐与字节计数。完成后在两端展开「SHA-256 通过」并比对摘要，说明 ACK 的触发条件。 |
| 4 | 选择 `256 KiB/s`，再发样例，接收方确认后在发送端取消 | 两端应出现「已取消」，接收端没有下载入口。紧接着再发一个文件，展示同一数据通道可继续使用。 |
| 5 | 选「不限速」并再发样例 | 查看发送缓冲峰值和背压等待计数。等待次数取决于浏览器排空速度，可以用接近单文件上限的本地文件重试。 |

## 单机 TURN 演示

当本机直连受网络权限或系统策略影响时，可以在同一台电脑上用 Chrome 的两个窗口走 TURN。需要 Go 1.24 或更新版本，第一次运行会下载 Go 依赖。

在终端一启动本机 TURN 服务。

```sh
cd tools/turn-demo
go run .
```

在项目根目录的终端二启动 CampusDrop。

```sh
HOST=127.0.0.1 ICE_TRANSPORT_POLICY=relay ICE_SERVERS_JSON='[{"urls":"turn:127.0.0.1:13479?transport=tcp","username":"campusdemo","credential":"campusdrop-loopback"}]' npm run dev
```

在 Chrome 两个窗口打开 `http://127.0.0.1:5173`，建房并传输样例。路径会显示「TURN 中继」。该实验服务只监听回环地址，也只向回环地址转发。跨设备实验需要部署双方均可访问的 TURN 服务并配置相应凭据。

## 讲解代码时从哪里开始

| 文件 | 可以回答的问题 |
| --- | --- |
| [server/signaling.js](../server/signaling.js) | 房间怎么创建？同房信令如何转发？旧会话为什么不能影响新对端？ |
| [src/network/peer.js](../src/network/peer.js) | 由谁先产生 Offer？先于 SDP 到达的 ICE 候选如何处理？连接路径从哪项统计读取？ |
| [src/network/transfer.js](../src/network/transfer.js) | 接收同意、文件分块、校验、确认、取消分别在哪个状态发生？ |
| [src/network/protocol.js](../src/network/protocol.js) | 如何区分文件、分块序号和有效载荷？文件元数据如何检查？ |
| [src/network/flow.js](../src/network/flow.js) | 发送过快时，应用为什么要停下来？什么事件能唤醒发送端？ |

## DataChannel 应用层协议

控制帧为 JSON 字符串，数据帧为二进制。双方各自编号，传输 ID 在单侧发送方向递增。每个二进制帧前 8 字节由两个大端无符号 32 位整数构成，依次保存传输 ID 和从 0 开始的分块序号，之后是最多 16 KiB 的文件内容。

```mermaid
sequenceDiagram
    participant A as 发送端
    participant B as 接收端
    A->>B: meta(id, name, mime, size)
    B->>A: accept(id)
    loop 按顺序传输
        A->>B: 二进制帧(id, seq, bytes)
    end
    A->>B: end(id, SHA-256)
    B->>B: 校验序号、字节数与摘要，生成下载
    B->>A: ack(id, SHA-256)
```

- 接收端可对提议返回 `reject`。任一方可发送 `cancel`，同方向上一份文件结束后，发送队列继续推进。
- 背压通过 `bufferedAmount` 和 `bufferedamountlow` 实现。超过高水位时，发送循环等待事件。限速则在应用层按累计发送字节和经过时间主动延迟。
- `host` 是本机接口候选，`srflx` 是经 STUN 得到的映射候选，`relay` 是 TURN 中继候选。当前选中候选对的任一端为 `relay` 时，界面显示 TURN 中继。如果浏览器报告了客户端到 TURN 的协议，也会单独显示，例如到 TURN 使用 TCP，候选对仍显示 UDP。ICE RTT 和应用吞吐来自不同的测量层。
- 诊断中的应用层字节计数只统计文件有效载荷。缓冲峰值是浏览器 DataChannel 队列的采样值，RTT 来自 ICE 候选对统计。实际链路开销还包括控制消息、应用头和底层协议。
- 接收端将分块暂存在内存中，并在校验通过后重组成 Blob。摘要检查针对本次接收的内容，房间码用于临时配对。

要对比直连与 TURN，可在配好 TURN 后以 `ICE_TRANSPORT_POLICY=relay` 重新启动，观察候选对、RTT 与吞吐的变化。在实验记录中写下候选类型、RTT、文件大小、耗时、背压等待次数和网络环境，保留实际观察值。
