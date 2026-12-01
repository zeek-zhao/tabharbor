 Feature: 2026-12-01 M4：网易云外链解析、音频/外链互斥与外链失败统一文案
  作为主页音乐卡片使用者
  我希望网易云 outchain 外链按现行可嵌入格式解析、本地音频与外链 iframe 互斥、
  外链加载失败给出统一可读文案与新标签兜底
  以便外链播放行为可预期、失败不困惑

  # 真机核验结论（2026-12-01 MCP 浏览器）：旧格式 /outchain/type=2?id=… 已
  # 302→404 失效；现行可嵌入格式为 /outchain/player?type=<t>&id=<id>&auto=0&height=<h>。

  场景: outchain player 链接解析 type/id/height 且强制不自动播放
    当 解析网易云外链 "https://music.163.com/outchain/player?type=2&id=27867073&auto=1&height=66"
    那么 外链嵌入地址为 "https://music.163.com/outchain/player?type=2&id=27867073&auto=0&height=66"

  场景: 旧格式 outchain 链接归一化为 player 嵌入格式
    当 解析网易云外链 "https://music.163.com/outchain/type=4?id=27867073&height=90"
    那么 外链嵌入地址为 "https://music.163.com/outchain/player?type=4&id=27867073&auto=0&height=90"

  场景: 缺少 id 的 outchain 链接被拒绝
    当 解析网易云外链 "https://music.163.com/outchain/player?type=2"
    那么 网易云外链解析结果为拒绝

  场景: 高度不在白名单时回落默认 66
    当 解析网易云外链 "https://music.163.com/outchain/player?type=2&id=27867073&height=555"
    那么 外链嵌入地址为 "https://music.163.com/outchain/player?type=2&id=27867073&auto=0&height=66"

  场景: 本地音频播放与外链 iframe 互斥
    那么 播放本地曲目时移除外链容器
    并且 嵌入外链时本地音频处于暂停态
    并且 本地暂停后恢复外链嵌入
    并且 自动连播路径不恢复外链容器

  场景: 外链加载失败给出统一文案与新标签兜底
    那么 主页外链兜底区展示统一文案"链接失效，无法加载"
    并且 兜底打开按钮沿用外链源地址
