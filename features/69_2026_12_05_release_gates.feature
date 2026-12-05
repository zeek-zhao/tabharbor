# language: zh-CN
# 2026-12-05 发布前复核收口：P1×3 + P2×2 + P3×5（文档《TabHarbor 发布前复核与 v0.5.0 发布策略》）
# 纯函数与静态契约直测；真机取证见 tests/e2e-chromium.mjs。
功能: v0.5.0 发布前问题收口

  # ---------- P1（必须修）----------

  场景: P1-2 存量 Cookie 模式一次性迁移到路径模式
    假如 存量设置为 Cookie 模式且未标记迁移
    当 对该存量设置执行一次设置迁移
    那么 迁移后模式为 path 且 modeMigrated 为 true
    当 对已迁移配置再次执行设置迁移
    那么 二次迁移仍为 path 且不再改变

  场景: P1-2 用户显式 Cookie 不被迁移覆盖
    假如 存量设置为 Cookie 模式且已显式标记迁移
    当 对显式 Cookie 配置执行设置迁移
    那么 用户显式 Cookie 不被迁移覆盖

  场景: P1-3 开启页面加速自动打开 gh 通道
    假如 配置为页面加速开启且 gh 通道关闭
    当 应用页面加速联动纯函数
    那么 联动后 gh 通道被自动打开

  场景: P1-3 关闭页面加速不改 gh 通道存储值
    假如 配置为页面加速关闭且 gh 通道开启
    当 应用页面加速联动纯函数
    那么 页面加速关闭时 gh 通道存储值保持不变

  场景: P1-1 UI 走消息通道单一写者且 SW 重读最新配置
    那么 shell.js 不再直接写 DNR 规则而改走消息通道
    并且 service worker 提供 ghProxy:sync 处理并重读最新配置

  场景: P1-1 并发后最终规则与 storage 配置一致
    假如 模拟 UI 落库新配置与 SW 持旧配置并发
    当 SW 以最新 storage 快照重算规则
    那么 最终规则数与最终 storage 配置一致

  # ---------- P2（应当修）----------

  场景: P2-1 页面加速关闭时 gh 开关强制渲染 off
    那么 shell.js 在 pageProxy 关闭时强制 gh 开关渲染为 off

  场景: P2-2 权限按生效通道最小化
    当 以页面加速关闭的配置计算权限 origin
    那么 权限 origin 不含 github.com 网页域
    当 以页面加速开启的配置计算权限 origin
    那么 权限 origin 含 github.com 网页域

  # ---------- P3（顺手修）----------

  场景: P3-1 导入丢弃未知顶层键且保留白名单键
    当 导入含未知顶层键的设置快照
    那么 导入结果丢弃未知顶层键并保留白名单键

  场景: P3-4 空 KEY 导入强制关闭
    当 导入含未知字段且无 KEY 的加速配置
    那么 导入结果的 PROXY_KEY 为空
    并且 导入结果的加速配置不含未知字段

  场景: P3-4 带 KEY 导入保持开启
    当 导入带 KEY 的加速配置
    那么 导入结果带 KEY 时保持 enabled 为 true

  场景: P3-3 manifest 声明最低 Chrome 版本
    那么 manifest 声明 minimum_chrome_version 为 101

  场景: P3-5 release 校验 tag 与 manifest 版本一致
    那么 release.yml 含 tag 与 manifest 版本一致性校验
