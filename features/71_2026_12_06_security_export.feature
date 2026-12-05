Feature: v0.5.2 安全与存储——导出剔除 Token / Gist 派生加固 / 配额防护
  作为 TabHarbor 用户
  我希望导出文件不含 GitHub Token、加密备份不因公开 login 可解、本地存储不被写爆
  以便迁移分享不泄密、备份恢复可控、回收站与快照不撑满配额

  背景:
    给定 测试环境已重置

  # ---- P1-1：导出剔除 ghToken（行为断言：真实调用 settingsForExport）----
  场景: 导出设置剔除 ghToken 但保留其它字段
    假如 一份含 ghToken 与 ghProxy.key 的完整设置
    当 用 settingsForExport 生成导出设置
    那么 导出设置的 ghToken 为空且 ghProxy.key 为空
    那么 导出设置保留 theme 与 openMode 且不带未知篡改

  场景: 完整快照与加密信封都不含 ghToken
    假如 一份含 ghToken 的模型与设置
    当 用 buildFullSnapshot 生成快照并用 sealSnapshot 加密后解密
    那么 快照 settings 的 ghToken 为空
    那么 解密后的快照 settings 的 ghToken 仍为空

  场景: 导入空 Token 的完整快照不被拒绝且提示重填
    假如 一份 ghToken 为空的导出设置
    当 用 normalizeImportedSettings 收敛该设置
    那么 导入成功且 ghToken 为空且其它字段保留
    那么 需要重填 Token 的判定为真

  # ---- P1-1b：Gist 密码派生 login+盐（行为断言：加解密往返）----
  场景: 随机盐派生密码可加密解密备份
    假如 一个 GitHub login 与本地随机盐
    当 用 login 加盐派生密码加密快照再解密
    那么 新派生密码能解开用新派生加密的快照

  场景: 旧 login 派生密码仍能解开旧备份
    假如 一份仅用 GitHub login 加密的旧快照
    当 用旧 login 密码解密该快照
    那么 旧备份可被解密且数据一致

  场景: 恢复时新派生失败会回退到旧 login 密码
    假如 一份仅用旧 login 加密的 Gist 快照
    当 先用 login 加盐派生解密失败再回退旧 login
    那么 回退后成功解密且标记使用了兼容路径

  # ---- P1-2：配额防护与回收站上限（行为断言：注入 storage）----
  场景: 接近配额时拒绝写入本地快照并给出可读提示
    假如 一个注入的 storage 报告用量超过 8MB
    当 用 saveLocalBackup 写入快照
    那么 写入被拒绝且提示包含本地存储接近上限
    那么 快照列表未被改动

  场景: 存储写入抛 quota 错误被分类为可读文案
    假如 一个注入的 storage 在 set 时抛 quota 超限错误
    当 用抛 quota 的 storage 写入快照
    那么 抛出可分类的 quota 错误且文案可读

  场景: 回收站超过上限时淘汰最旧条目
    假如 回收站已有 200 条且新增一条
    当 用 appendTrash 追加该条目
    那么 回收站仍为 200 条且最新条目在首位
    那么 被淘汰的是最旧的一条
