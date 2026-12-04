功能: 过滤闭环、工具栏补全与定位高亮（TH-PLAN-2026-12-02-01 批次 P0-1/P0-2/P0-3）

  背景:
    假如 已装配 mock chrome v2

  场景: openOnly 空集时视图为空
    假如 openOnly 开启且当前无任何打开标签
    那么 openOnlyFilter 返回空 windows 空分组与空标签数组
    并且 不再透传全量模型

  场景: 可见视图组合口径统一
    假如 存在 visibleModel 纯组合入口
    那么 visibleModel 先套搜索过滤再套 openOnly 过滤
    并且 渲染路径全部经由同一组合入口取视图

  场景: 键盘导航只面对可见视图
    假如 openOnly 开启且部分叶子处于关闭状态
    那么 方向键导航序列不包含被过滤隐藏的关闭叶子
    并且 相邻删除焦点计算同样基于可见视图

  场景: 快捷栏单按钮循环切换前后台打开
    假如 快捷栏存在 open-mode 单按钮
    那么 点击在前台与后台打开模式间循环切换
    并且 aria-pressed 反映当前是否后台打开
    并且 openTabMode 经 saveSettingsPatch 持久化
    并且 设置外观面板显示同一状态且可切换

  场景: openMode 三端同步
    假如 settings 广播携带 openTabMode 变更
    那么 三端按钮态随订阅同步刷新

  场景: 手动刷新同步
    假如 快捷栏存在 refresh-sync 按钮
    那么 点击后请求 service worker 执行快照同步
    并且 有变更时刷新主宿主与 PiP 视图且不由 UI 落盘
    并且 toast 展示同步结果或已同步文案
    并且 错误路径给出可读提示不静默失败

  场景: 定位命中祖先展开并强高亮
    假如 当前激活标签所在窗口与分组均处于折叠状态
    那么 定位命中后祖链展开目标行滚动到中心
    并且 目标行同时携带 selected 与 locate-highlight
    并且 高亮在约 2 秒后自动清除
    并且 样式遵守 prefers-reduced-motion 降级为静态高亮

  场景: 定位失败与普通选中不加高亮
    假如 定位未命中目标或激活的是插件自身页
    那么 不添加 locate-highlight
    并且 普通单击选中不触发定位高亮
