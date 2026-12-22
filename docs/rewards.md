# 景区事件发券与核销

本模块用 server 作为发券、库存、卡券归属和核销的唯一事实来源。场景运行时不再持有券 ID，也不能直接请求发券。

## 本地运行

1. 在 `server` 目录运行 `pnpm run dev:local-rewards`。该命令启动带副本集的临时 MongoDB 和正常 Harmony server，不依赖本机安装 MongoDB。首次运行会下载 MongoDB 可执行文件，之后复用缓存。
2. 启动 Admin 的 Web 开发服务，进入“卡券 → 景区卡券与事件”。开发库已有一个本地演示景区、景点、门店、券种、发放方案和规则。
3. 启动 tour H5（默认 `http://localhost:8092`）。剧情页面通过 query 中的 `rewardSpotId` 绑定运营景点；未显式传 `rewardSceneVersionId` 时，宿主从 server 获取当前已发布版本。
4. 卡包地址为 `#/pages/coupons/index`，商家入口为 `#/pages/rewards/merchant`。H5 商家页在开发构建中提供粘贴券码的调试输入；微信真机使用 `uni.scanCode`。

本地命令示例：

```powershell
pnpm --dir server run dev:local-rewards
pnpm --dir admin run dev:antd
pnpm --dir tour run dev:h5
```

`dev:local-rewards` 的资料在进程退出后消失，不连接 `.env` 中的正式数据库。

## 事件与场景

Editor 的 Coupon 行为只有一个“事件触发名称”。场景版本发布到 server 时同时提交打卡点节点 ID 和 Coupon 事件名称。Admin 从当前版本发现这些事件，并把它们与发放方案关联。

- 打卡由宿主调用 `reportCheckIn`，server 记录“玩家＋景点＋点位”的首次事实。
- Coupon 行为由宿主调用 `reportNamedEvent`；行为序列不等待结果。
- `system.all-checkins-completed` 只能由 server 产生。一个玩家在一个景点最多形成一次完成事实。
- 发布新打卡集合时，server 使用生效瞬间的规则快照结算已经满足新集合的玩家。失败可在 Admin 中重试。
- 规则仅命中到达 server 时有效的版本。新增规则、改券面或增删点位均不追溯已发卡券。

宿主适配器位于 `tour/src/services/rewardReporter.ts` 和 viewer 的对应服务中。`SceneryViewer.vue` 通过 `SceneRewardReporter` 接收结果，不导入 HTTP、登录令牌或服务器地址。

## 动态券码

顾客卡券页调用受登录保护的 `POST /api/mini/rewards/wallet/:id/code`。30 秒随机凭证只以哈希保存在 server，二维码内容是受控 HTTPS 地址，不包含玩家或卡券 ID。

- tour 内扫码把二维码中的随机凭证交给 server 换取 60 秒扫码资格。
- 微信原生扫码先打开 tour H5 的 `scan-bridge` 页面，再由受控页面启动小程序并携带该随机凭证。
- 核销确认时再次校验员工、门店、卡券归属、状态、有效期、适用门店和扫码资格，并在一个事务内完成占用。
- 员工不能核销自己的券；撤销员工或停用门店会立即阻止后续确认。

生产构建必须把 `REWARD_SCAN_BRIDGE_URL` 配置为已在微信业务域名中登记的 tour HTTPS 页面。该页面必须位于微信内可调用小程序启动能力的域名下。不要把它指向静态文件或会记录 query 的第三方统计页面。

## Server 数据结构

`server/src/models/Reward.ts` 保存独立的运营主体、景点、场景发布版本、门店、员工授权、券种版本、发放方案、规则版本、打卡/完成事实、幂等回执、发放记录、卡券快照、券码展示会话、扫码资格和核销记录。旧的 Coupon/UserCoupon 集合不参与新流程，也不做迁移。

写入事件、库存和卡券需要 MongoDB 事务，因此运行数据库必须是副本集。单机本地使用 `dev:local-rewards` 或自行初始化副本集。

`pnpm --dir server run test:rewards` 用内存副本集验证幂等重试、全部打卡、最后一份库存并发、动态码、授权核销和重复核销。
