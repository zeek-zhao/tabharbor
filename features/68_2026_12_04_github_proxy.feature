# language: zh-CN
# 2026-12-04 GitHub 加速集成（来源：zeek-zhao/ai-tools → proxy/cloudflare-github-proxy/extension）
# 已定口径：只支持 *.workers.dev（不做自定义域名）；passBackup 默认关；集成后下线独立扩展。
# 本 feature 只覆盖可直测的纯函数与静态契约；真机重定向效果见 tests/e2e-chromium.mjs。
功能: GitHub 加速（declarativeNetRequest 重定向）
  把 github / api / raw / gist / codeload 五个域的请求重定向到用户自建 Cloudflare Worker。
  规则号段固定 9101–9105，KEY 不进备份导出，权限走运行时申请、拒绝即降级为未授权。

  场景: 代理地址只接受 workers.dev 子域
    当 归一化代理地址 "https://cloudflare-github-proxy.zeek-zhao.workers.dev/"
    那么 归一化主机为 "cloudflare-github-proxy.zeek-zhao.workers.dev"
    并且 代理地址 "https://gh.example.com" 被判非法
    并且 代理地址 "workers.dev" 被判非法
    并且 代理地址 "https://a.workers.dev.evil.com" 被判非法

  场景: PROXY_KEY 必须是 32 位十六进制
    那么 PROXY_KEY "0123456789abcdef0123456789abcdef" 校验通过
    并且 PROXY_KEY "0123456789abcdef" 校验失败
    并且 PROXY_KEY "zz23456789abcdef0123456789abcdef" 校验失败
    并且 PROXY_KEY "" 校验失败

  场景: Cookie 模式重定向地址不含 KEY
    假如 GitHub 加速配置为已启用且通道全开
    当 以 cookie 模式构造重定向规则
    那么 生成 5 条规则且号段为 9101 到 9105
    并且 github 通道替换目标为 "https://cloudflare-github-proxy.zeek-zhao.workers.dev/gh\1"
    并且 规则替换目标均不含 PROXY_KEY

  场景: 路径模式重定向地址带 KEY
    假如 GitHub 加速配置为已启用且通道全开
    当 以 path 模式构造重定向规则
    那么 生成 5 条规则且号段为 9101 到 9105
    并且 github 通道替换目标为 "https://cloudflare-github-proxy.zeek-zhao.workers.dev/gh/0123456789abcdef0123456789abcdef\1"

  场景: 通道全关时不生成任何规则
    假如 GitHub 加速配置为已启用且通道全关
    当 以 cookie 模式构造重定向规则
    那么 通道全关时生成 0 条规则且状态为配置不完整

  场景: 单通道开关只影响自身规则
    假如 GitHub 加速配置为已启用且只开 api 通道
    当 以 cookie 模式构造重定向规则
    那么 生成 1 条规则且规则 id 为 9102

  场景: 规则不包含 websocket 资源类型
    假如 GitHub 加速配置为已启用且通道全开
    当 以 cookie 模式构造重定向规则
    那么 所有规则的 resourceTypes 均不含 websocket
    并且 所有规则均带 regexFilter 与 priority

  场景: passBackup 关闭时排除扩展自身请求
    假如 GitHub 加速配置为已启用且通道全开
    当 以 cookie 模式构造重定向规则
    那么 所有规则均排除扩展发起者

  场景: passBackup 开启时不排除扩展自身请求
    假如 GitHub 加速配置为已启用且通道全开并允许备份走代理
    当 以 cookie 模式构造重定向规则
    那么 规则条件不含 excludedInitiatorDomains

  场景: 未启用时不生成规则且状态为未启用
    假如 GitHub 加速配置为未启用
    那么 状态文案为未启用且规则数为 0

  场景: 配置损坏时降级为配置不完整
    假如 GitHub 加速配置使用非法代理地址 "https://gh.example.com"
    那么 状态文案以配置不完整开头

  场景: 未授权时状态为未授权且不影响其它功能
    假如 GitHub 加速配置为已启用且通道全开
    那么 未授予主机权限时状态为未授权

  场景: 规则写入失败时状态带可读错误
    假如 GitHub 加速配置为已启用且通道全开并带写入错误
    那么 状态为规则应用失败且文案可读

  场景: 备份导出不含 PROXY_KEY
    假如 设置含已配置的 PROXY_KEY
    当 构造完整快照与明文导出
    那么 两份导出内容均不含 PROXY_KEY
    并且 本机设置仍保留 PROXY_KEY

  场景: 导入时丢弃未知字段且 KEY 缺失置空
    当 导入含未知字段且无 KEY 的加速配置
    那么 导入结果的加速配置不含未知字段
    并且 导入结果的 PROXY_KEY 为空

  场景: DNR 封装只删自身号段
    当 清理加速规则且存在他人规则
    那么 只删除 9101 到 9105 号段
    并且 他人规则保持原样

  场景: DNR 写入失败返回可读错误
    当 写入加速规则但接口抛错
    那么 封装返回失败且错误可读

  场景: manifest 声明加速所需最小权限
    那么 manifest 含 declarativeNetRequest 权限
    并且 manifest 含 5 个 GitHub 域与 workers.dev 可选主机权限
    并且 manifest 不含 cookies webRequest all_urls

  场景: 三端设置分区含加速控件
    那么 两份 HTML 均含 GitHub 加速分区与全部控件 ID
    并且 设置分类仍为外观快捷键备份复制
