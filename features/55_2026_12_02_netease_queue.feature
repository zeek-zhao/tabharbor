功能: 网易云队列适配、权限链路与平台候选补强（TH-PLAN-2026-12-02-02 批次 P0-5/P1-1/P1-2）

  背景:
    假如 已装配 mock chrome v2

  场景: 网易云外链解析为结构化元数据
    假如 存在 parseNeteaseOutchain 纯函数
    那么 type 2 单曲链接解析出 type id 与 height
    并且 type 4 歌单链接解析出 type id 与 height
    并且 旧路径段格式归一化解析
    并且 缺 id 时拒绝解析

  场景: 歌单详情映射为我方队列
    假如 存在 playlistDetailToQueue 纯函数与真实裁剪 payload
    那么 映射出 3 条曲目且字段齐备
    并且 曲目含 id title artist cover duration sourceUrl externalId provider playable fee
    并且 时长由毫秒换算为秒

  场景: 空 tracks 歌单报错
    假如 歌单 payload 的 tracks 为空
    那么 抛出网易云列表获取失败的可读错误

  场景: 曲目元数据清洗
    假如 存在 normalizeNeteaseTrack 纯函数
    那么 空作者清洗为空串不抛错
    并且 非法或缺失时长归零
    并且 未知字段安全降级不进队列 schema 白名单

  场景: 列表拉取失败文案
    假如 fetchNeteasePlaylistDetail 以注入 fetcher 运行
    那么 http 非 200 时提示检查网络或改用外链试听
    并且 code 非 200 时提示检查网络或改用外链试听
    并且 请求地址不含源码硬编码协议字面量

  场景: service worker 拉取契约
    假如 后台脚本注册网易云拉取消息
    那么 消息类型为 netease-playlist-detail
    并且 无可选主机权限时返回 NEED_PERMISSION
    并且 成功时回传歌单 payload

  场景: 主页权限申请链路
    假如 用户点击获取网易云列表
    那么 先经 permissions contains 判断再经 permissions request 申请
    并且 申请的 origin 为 music.163.com 可选主机权限
    并且 被拒绝时给出可读提示不静默

  场景: 队列接入我方上下曲与列表
    假如 网易云队列已加载
    那么 我方上一曲 下一曲按队列循环切换当前曲
    并且 列表区渲染队列曲目并高亮当前曲
    并且 队列仅存会话内存不写入持久化配置

  场景: 不可直播曲目回退单曲外链试听
    假如 当前曲 playable 为假且无音频直链
    那么 外链 iframe 渲染当前曲的单曲 outchain 播放器且 auto 为 0
    并且 我方播放暂停进度歌词对该曲置灰并注明
    并且 audioUrl 可播时走原生 audio 全套控件

  场景: 候选一键填入后自动解析
    假如 用户点击平台候选的一键填入并解析
    那么 复用解析并应用流程立即解析
    并且 失败在来源输入区给可读原因
    并且 候选标注真机核验状态

  场景: 获取网易云列表入口
    假如 音乐设置渲染获取按钮
    那么 网易云平台下按钮可用
    并且 拉取中显示加载态
    并且 成功后提示歌单名与曲目数

  场景: 天气定位宿主不支持文案
    假如 geoDiagnosticMessage 收到 no api 原因
    那么 文案明确当前插件宿主不支持浏览器定位并保留手动城市

  场景: 设置动作行可换行且拉取按钮已绑定
    假如 设置面板样式与绑定源码已加载
    那么 动作行窄屏必须换行不溢出
    那么 拉取按钮在音乐动作委托绑定列表中

  场景: 拉取守卫用网易云解析器提取类型与歌单 id
    假如 requestNeteaseQueue 源码已加载
    那么 拉取守卫经 parseNeteaseOutchain 校验 type=4 与 id
    那么 拉取守卫不再依赖 parseMusicEmbed 的 externalId

  场景: 拉取成功后卡片自动显示并进入队列模式
    假如 requestNeteaseQueue 源码已加载
    那么 队列激活只看会话队列本身不依赖外链 provider
    那么 拉取成功启用音乐卡片并从首曲进入队列渲染

  场景: 队列模式下隐藏空态提示并按可播性置灰非队列控件
    假如 requestNeteaseQueue 源码已加载
    那么 队列模式不算空态
    那么 队列不可直播时其余控件仍置灰但上一曲下一曲可用
