# 私人聊天网关

适合一台 Mac mini 同时运行出逃计划和 OpenClaw。插件独立安装，网页服务无需安装聊天客户端。关闭网关不影响排期、账本、相册。

## 连接范围

| 通道 | 核对的包 | 本项目支持 |
| --- | --- | --- |
| QQ | @tencent-connect/openclaw-qqbot 2.0.4 | 私聊与群聊中的 /trip 指令，群内按腾讯插件的 @ 规则触发 |
| 微信 | @tencent-weixin/openclaw-weixin 2.4.10 | 一对一私聊中的 /trip 指令 |
| 普通微信群 | 上述微信包只声明 direct | 用行程列表上的复制按钮分享集合点与当日顺序 |

在腾讯 QQ 插件的源码中，通道 ID 是 qqbot，群和私聊的 From 分别含 group 与 c2c。微信插件通道 ID 为 openclaw-weixin。自己的插件把通道、账号和 From 组成摘要，按会话授权。测试过本地 OpenClaw 安装和模拟事件，尚未验证实际账号、机器人审核或真实消息投递。普通微信群、自动收取聊天截图、自由对话、持续监听和主动群推送未实现。截图请在网页「记一笔」识别并核对。

虚拟机可以用来隔离测试环境，无法为聊天账号增加平台没有开放的会话类型。项目未内置个人客户端、模拟器或自动点击脚本。扫码、手机校验、平台审批由本人完成。

## 先配置两个进程

1. 独立安装 [OpenClaw](https://docs.openclaw.ai/) 并使用受支持且已更新的 Node。测试 CLI 版本为 2026.12.16。建议给旅行机器人使用独立配置，关闭不需要的工具、主机操作和其他聊天处理器。
2. 在出逃计划的 .env 增加 TRIP_GATEWAY_KEY。用 `openssl rand -hex 32` 生成，至少 24 个字符，独立于 HOST_KEY 和模型密钥。重新运行 `sh deploy.sh` 或重启原生服务。若未设置密钥，/bridge 不接受请求。
3. 给 **OpenClaw Gateway 进程** 提供同一 TRIP_GATEWAY_KEY 和 TRIP_URL=http://127.0.0.1:4317。若两者分开运行，改成受信任的 HTTPS 服务根地址。不同容器里的 127.0.0.1 指向各自容器。不要把密钥发送到群里，也不要把整个旅行 .env 或数据库挂载给机器人。
4. 从项目根目录审阅 plugins/escape-trip/index.js 与 manifest。该插件注册 /trip，读取上述两个环境变量，调用固定的 /bridge 地址。仅在信任源代码并同意授权后运行本地安装。下列命令适用于上述 CLI，安装参数会确认本地来源和插件能力。

```sh
openclaw plugins install --force --accept-capabilities ./plugins/escape-trip
openclaw plugins inspect escape-trip --runtime
```

5. 选择需要的腾讯通道。按[腾讯 QQ 插件文档](https://github.com/tencent-connect/openclaw-qqbot/blob/main/README.zh.md)申请并配置机器人，限制允许的群与发送者，保留群聊 @ 触发。微信按[腾讯微信插件文档](https://github.com/Tencent/openclaw-weixin)完成扫码。先检查目标版本与本机 Gateway 的兼容性。

```sh
# 微信私聊
openclaw plugins install npm:@tencent-weixin/openclaw-weixin@2.4.10
openclaw channels login --channel openclaw-weixin

# QQ，凭据请通过本机安全配置提供
openclaw plugins install npm:@tencent-connect/openclaw-qqbot@2.0.4
```

6. 启动或重启 Gateway。若使用系统服务，需将变量写进该服务的运行环境。仅在另一个终端设置不会生效。不要暴露 Gateway 管理端口。

## 验收

- 在预期 QQ 群里 @机器人后发 `/trip 绑定`，或者在微信私聊发同一指令。每个会话的口令有效十分钟，重新申请会作废前一个。
- 队长在网页右上角「更多 → 聊天连接」输入会话码与备注。请确保口令来自目标群，勿采用陌生人转发的口令。绑定的是整段会话，该会话里能使用命令的人都可查询共享行程并提交消费草稿。
- 依次测试 `/trip 集合`、`/trip 下一站` 和 `/trip 行程 2`。下一站取全队第一项未打卡安排。指令直接查询本地数据库，无需聊天模型。
- 发送 `/trip 记账 168.50 晚饭 小林垫付`。队长在账本核对金额、付款人和分摊名单。未确认前不参与 AA；重复的待核对文本会去重。
- 找另一个未绑定会话验证无法读取行程。网页解除连接后再次查询也应失败。命令不会返回私人偏好、API 密钥、队员会话令牌或账本明细。

若没收到指令回复，先确认腾讯插件本身能够收发、账号与群在允许列表中、Gateway 识别该发送人有命令权限，再检查插件运行时、网关密钥和出逃计划 /health。任何签名为陌生格式的会话都会被拒绝。

## 在普通微信群分享当天安排

[Tencent 微信插件关于群聊的公开讨论](https://github.com/Tencent/openclaw-weixin/issues/42) 仍无法作为个人微信群可接收 @ 的依据。网页可直接复制当日文字，或让队长在行程页点复制图标 → 创建群分享链接。手动发到微信群后，持链接者无需加入小队即可查看该日标题、集合点、所有站点名称、时间、打卡状态及交通摘要。若酒店名或地点不宜公开，请自行编辑文字分享。

- 服务器需要在收件人可访问的网络。无法直接打开时可复制到系统浏览器。链接有效期 24 小时，再创建同一天的链接会替换旧链接，队长可主动撤销。只读页每 30 秒更新，撤销不会删除他人已看过或保存的内容。
- 无需把队长设备码或网关密钥发给任何人。只读接口不返回人员、订单、策略、金额、私密需求、图片、备注或联系方式字段。地点名和标题由团队填写，分享前先核对内容。
- 已绑定的 QQ 或微信私聊还可发送 /trip 交通 查询下一段交通，/trip 行李 查询相关站点。使用新指令只需更新旅行服务。
