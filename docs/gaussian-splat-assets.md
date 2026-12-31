# 在线高斯泼溅资产

Admin 的“资源管理 → 上传高斯泼溅”是 `.rad` 的唯一上传入口。Editor 的本地文件、URL 和普通资源包导入会拒绝 RAW 文件；已有场景中的旧模型引用仍可加载，地形和地面泼溅的内部链路不受影响。

## 入库结果

一次成功上传会产生两个共享同一稳定身份的资产记录：

- `gaussian-splat`：不直接展示给场景编辑者的源文件依赖。
- `gaussian-splat-config`：Editor 资产面板中的可拖放条目，位于根目录下的“高斯泼溅”分类。

配置文件包含内容修订、SHA-256、Spark 解析出的格式/高斯数/块信息、坐标归一化和默认渲染参数。文件格式索引仍由 `.rad` 自身提供，配置文件不复制大块索引或高斯数据。

上传先写入 `.staging` 分区，以 8 MiB 分片续传。完成时校验完整 SHA-256 和 RAD 文件头，再切换配置指针。替换保留配置资产 ID、组件覆盖、公开状态和旧修订文件；正在进行的 Range 读取因此不会混用新旧字节。上传大小上限可通过 `GAUSSIAN_SPLAT_MAX_BYTES` 设置，默认 64 GiB。

## 运行时读取

组件的稳定入口是：

```text
GET /api/resources/gaussian-splats/:configAssetId/manifest
```

私有资产的清单需要 Editor 登录权限，清单中的配置和内容地址带路径绑定、按 UTC 日稳定的短期签名。配置 JSON 可通过普通资源管线读取，`.rad` 源文件始终受保护。公开场景首次引用配置资产时，场景服务会写入永久公开标记；此后清单和所有修订都可匿名读取，后续原地替换也继续公开。

大文件继续使用现有 Range 输出，并增加强 ETag、`If-Range` 和不可变修订缓存。公开资产只能隐藏或归档，不能彻底删除源文件。

## 场景使用

拖到 Editor 视口会在命中表面创建节点，并附加 `GaussianSplat` 组件；拖到层级面板会在目标父节点原点创建。位置、旋转和实例缩放只使用节点 Transform。

Inspector 中可覆盖外观、节点局部 AABB 裁剪、质量档、固定 LOD 和最大高斯数。关闭分组覆盖后恢复继承配置。Viewer、Tour 和微信小程序消费同一份 Schema 与配置；它们只负责各自的 Range、Spark 生命周期和节点挂载适配。

公开场景中的在线引用不会把 `.rad` 嵌入项目包。发布包只携带配置资产引用，因此 Editor、Viewer、Tour 和手机微信端都需要能访问 Harmony 资源服务。

## 本地验证

- `schema/tests/gaussianSplatConfig.test.ts`：默认值、覆盖和坐标约束。
- `schema/tests/gaussianSplatComponent.test.ts`：组件 props 和归一化矩阵。
- `server/tests/gaussianSplatSmoke.ts`：设置 `HARMONY_RAD_HEADER_FIXTURE` 后，用真实 RAD 文件头和内存 MongoDB 验证上传、签名访问、公开标记及原地替换。
