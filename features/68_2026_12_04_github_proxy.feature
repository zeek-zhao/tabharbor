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
    假如 GitHub 加速配置为已启用且通道全开且页面加速开启
    当 以 cookie 模式构造重定向规则
    那么 生成 5 条规则且号段为 9101 到 9105
    并且 github 通道替换目标为 "https://cloudflare-github-proxy.zeek-zhao.workers.dev/gh\1"
    并且 规则替换目标均不含 PROXY_KEY

  场景: 路径模式重定向地址带 KEY
    假如 GitHub 加速配置为已启用且通道全开且页面加速开启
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
    并且 设置分类仍为外观快捷键备份加速复制

  # —— 2026-12-04 复核修复（文档《GitHub加速启用失败-根因与AI提示词》）——
  # 漏测点：UI 保存走 toStoredGhProxy 投影（丢派生字段），判定若不再归一化即恒误报。

  场景: 投影往返应复原 hostValid（P0-1 根因回归）
    假如 GitHub 加速配置为已启用且通道全开
    当 把配置投影为落库形态再归一化
    那么 再归一化结果 hostValid 为 true
    并且 投影不含 hostValid 与 hostError 字段
    并且 以投影配置构造重定向规则为 4 条（github 网页默认不代理）

  场景: 非法地址投影往返给出可读文案且不出现 undefined
    假如 GitHub 加速配置使用非法代理地址 "https://gh.example.com"
    当 把配置投影为落库形态再归一化
    那么 再归一化结果 hostValid 为 false
    并且 再归一化的地址错误文案可读且不含 undefined
    并且 以该投影构造重定向规则为 0 条且状态为配置不完整

  场景: 排除发起者域只含扩展 ID 且为合法域名格式（P0-2）
    假如 GitHub 加速配置为已启用且通道全开
    当 以 cookie 模式构造重定向规则
    那么 排除发起者域恰为扩展 ID 一项
    并且 排除发起者域不含冒号与斜杠

  场景: Cookie 模式空 KEY 判为配置不完整且不出规则（P1-1）
    假如 GitHub 加速配置为已启用且通道全开但 KEY 为空
    那么 生成 0 条规则
    并且 状态文案为 Cookie 模式需先填写 PROXY_KEY

  场景: 只授予通配域即视为已授权（P1-3）
    当 模拟权限已授予 GitHub 五域与 Worker 通配域
    那么 权限判定为已授权
    当 模拟权限已授予 GitHub 五域与 Worker 精确域
    那么 权限判定为已授权
    当 模拟权限只授予 GitHub 五域
    那么 权限判定为未授权

  场景: 规则写入失败时回滚旧规则且错误脱敏（P2-2）
    当 写入加速规则失败且号段原有旧规则
    那么 封装返回失败且旧规则被回写
    并且 错误文案中的 KEY 被替换为掩码

  # —— 2026-12-04 复核（方案 B）：默认不代理 github 网页（地址栏还原）+ 默认路径模式 + pageProxy 开关 ——
  # 背景：DNR main_frame 重定向必然改写地址栏（机制限制），且 github.com HTML 被代理会破坏
  # 会话 Cookie 作用域 / 同源 fetch / OAuth redirect_uri；默认只代理 api/raw/gist/codeload 四个数据通道。

  场景: 默认配置为路径模式且 github 网页通道默认关
    那么 默认配置为路径模式且 gh 通道默认关且页面加速默认关

  场景: pageProxy 关闭时只有四个数据通道出规则
    假如 GitHub 加速配置为已启用且通道全开
    当 构造重定向规则
    那么 生成 4 条规则且号段为 9102 到 9105
    并且 无 github 网页通道规则

  场景: pageProxy 开启且 gh 通道开启后恢复五通道
    假如 GitHub 加速配置为已启用且通道全开且页面加速开启
    当 构造重定向规则
    那么 生成 5 条规则且号段为 9101 到 9105

  场景: pageProxy 缺省或非法值归一化为 false
    假如 GitHub 加速配置含非法 pageProxy 值
    那么 pageProxy 归一化为 false 且规则为 4 条

  场景: 默认路径模式无 KEY 不出规则且判配置不完整
    假如 GitHub 加速配置为已启用且通道全开且 KEY 为空且为路径模式
    那么 生成 0 条规则
    并且 状态文案为路径模式需 PROXY_KEY

  场景: 导出脱敏保留 pageProxy 且 KEY 置空
    假如 设置含已配置的 PROXY_KEY 且页面加速开启
    当 构造完整快照与明文导出
    那么 两份导出内容均不含 PROXY_KEY
    并且 导出内容保留 pageProxy 为 true
