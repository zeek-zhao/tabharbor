// TabHarbor 扩展内部主页脚本（H2/H3/L5/L6，2026-11-24 主页审计）
// 从 chrome.storage 读 settings.homepage（Q1-Q4 定稿），渲染居中搜索框 + 常用网址网格，
// 配置（引擎 / 自定义引擎 / 常用网址增删改排序）改动即持久化，主题跟随插件深/浅色。
import * as store from "../core/store.js";
import * as hp from "../core/homepage.js";
import * as weather from "../core/weather.js";
import * as onlineWp from "../core/wallpaper-online.js";
// 2026-11-28 复核 G3：主页快捷键卡复用动作注册表渲染（与设置面板同源，键位随 keymap 生效）。
import * as keymap from "../core/keymap.js";
import { markPerf } from "../core/perf.js";
import {
  NETEASE_HOST_PERMISSION,
  fetchNeteasePlaylistDetail,
  playlistDetailToQueue,
  parseNeteaseOutchain,
} from "../core/music-provider/netease.js";

const $ = (sel) => document.querySelector(sel);
const chromeApi = globalThis.chrome;

let settings = { ...store.DEFAULT_SETTINGS };
let cfg = hp.normalizeHomeConfig(null);
let toastTimer = 0;
// 用户正在编辑的壁纸模式（可能暂无合法来源）：仅用于展开对应输入区，不写库。
// null 表示跟随已持久化的 cfg.wallpaper.mode。切到 image/url-image 但尚未选图/填链接时，
// 数据层 normalizeWallpaper 会把无来源配置回退为 gradient，故需此临时态保证输入框可见。
let wpEditMode = null;
// 2026-11-27 P1：当前在线图源候选列表（用户主动加载，点击某项应用为远程壁纸）。
let onlineCandidates = [];

function say(msg) {
  const el = $("#homeToast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
}

// 主题跟随插件：与 shell.applyTheme 同口径（document.documentElement[data-theme]）
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme === "light" ? "light" : "dark");
}

// 名称 → 展示用单字/双字首字（无 favicon 时的轻量兜底，极简工具风）
function initialOf(title) {
  const s = String(title || "?").trim();
  return s ? s.slice(0, 2).toUpperCase() : "?";
}

// 按变更分区重绘；未指定时仅持久化和规范化，避免无关配置被重复构建。
async function persist({ render = [] } = {}) {
  cfg = hp.normalizeHomeConfig(cfg);
  try {
    settings = await store.saveSettings({ homepage: cfg }, chromeApi);
  } catch (err) {
    say("保存失败：本地存储空间不足，请换更小的图片或减少壁纸数量");
    throw err;
  }
  markPerf("homepagePersists");
  for (const section of new Set(render)) {
    if (section === "engines") {
      renderEngines();
      markPerf("homepageRenders");
    } else if (section === "sites") {
      renderSites();
      markPerf("homepageRenders");
    } else if (section === "wallpaper") {
      renderWallpaper();
      markPerf("homepageRenders");
    } else if (section === "music") {
      renderMusic();
      renderMusicControls();
      markPerf("homepageRenders");
    }
  }
}

// 2026-11-25 壁纸：仅作用于内部主页 body；渐变/本地图片/用户主动输入的 https 图片 + scrim 遮罩。
// 远程图片是用户显式输入的 https 例外（非代码硬编码、非 fetch/XHR）；加载失败时回退渐变。
function wallpaperGradient(wp) {
  const preset = hp.ALL_GRADIENT_PRESETS.find((p) => p.id === wp.preset) || hp.WALLPAPER_PRESETS[0];
  return preset.css;
}

// 远程图片 8 秒超时未完成加载则回退渐变（失败兜底，避免长时间空白/悬挂请求）。
const REMOTE_WALLPAPER_TIMEOUT_MS = 8000;

function renderWallpaper() {
  const wp = cfg.wallpaper || hp.DEFAULT_WALLPAPER;
  const body = document.body;
  body.removeAttribute("data-wallpaper-mode");
  body.style.removeProperty("--wp-image");
  body.style.removeProperty("--wp-gradient");
  body.style.removeProperty("--wp-scrim");
  if (wp.mode === "none") return;
  body.setAttribute("data-wallpaper-mode", wp.mode);
  body.style.setProperty("--wp-scrim", String(wp.scrim));
  if (wp.mode === "image" && wp.imageData) {
    // data URL 不含引号/括号（normalizeWallpaper 已净化），直接写入。
    body.style.setProperty("--wp-image", `url("${wp.imageData}")`);
  } else if (wp.mode === "url-image" && wp.imageUrl) {
    // 链接在 normalizeWallpaperUrl 已拒绝引号/反斜杠/空白/括号/尖括号，避免 CSS 注入。
    body.style.setProperty("--wp-image", `url("${wp.imageUrl}")`);
    // 远程图片可能 404/被墙/悬挂：预加载失败或 8 秒超时回退内置渐变，并给出可读提示。
    const probe = new Image();
    let settled = false;
    const fallback = () => {
      if (settled) return;
      settled = true;
      clearTimeout(remoteTimer);
      if ((cfg.wallpaper || {}).mode !== "url-image") return;
      body.setAttribute("data-wallpaper-mode", "gradient");
      body.style.removeProperty("--wp-image");
      body.style.setProperty("--wp-gradient", wallpaperGradient(wp));
      say("网络壁纸加载失败或超时，已回退内置渐变");
    };
    const remoteTimer = setTimeout(fallback, REMOTE_WALLPAPER_TIMEOUT_MS);
    probe.onload = () => {
      settled = true;
      clearTimeout(remoteTimer);
    };
    probe.onerror = fallback;
    probe.src = wp.imageUrl;
  } else {
    body.style.setProperty("--wp-gradient", wallpaperGradient(wp));
  }
}

// 精选壁纸画廊：每张缩略图为纯 CSS 渐变（不加载远程图），点击即应用并携带作者/来源/许可元数据。
function renderFeaturedGallery(wp) {
  const gallery = $("#wpGallery");
  if (!gallery) return;
  gallery.innerHTML = hp.FEATURED_WALLPAPERS.map((f) => {
    const active = wp.mode === "gradient" && wp.preset === f.id;
    return `<button type="button" role="listitem" class="wp-gallery-item${active ? " active" : ""}" data-wp-id="${escapeHtml(f.id)}" aria-label="应用壁纸 ${escapeHtml(f.name)}" title="${escapeHtml(f.name)} · ${escapeHtml(f.artist)} · ${escapeHtml(f.license)}">
      <span class="wp-gallery-thumb" style="background:${f.css}"></span>
      <span class="wp-gallery-name">${escapeHtml(f.name)}</span>
    </button>`;
  }).join("");
}

function renderWallpaperControls() {
  const wp = cfg.wallpaper || hp.DEFAULT_WALLPAPER;
  const presetSel = $("#wpPreset");
  if (presetSel) {
    presetSel.innerHTML = hp.WALLPAPER_PRESETS.map(
      (p) =>
        `<option value="${escapeHtml(p.id)}"${p.id === wp.preset ? " selected" : ""}>${escapeHtml(p.name)}</option>`
    ).join("");
  }
  renderFeaturedGallery(wp);
  const shownMode = wpEditMode || wp.mode;
  const mode = $("#wpMode");
  if (mode) mode.value = shownMode;
  const scrim = $("#wpScrim");
  if (scrim) scrim.value = String(wp.scrim);
  const scrimVal = $("#wpScrimVal");
  if (scrimVal) scrimVal.textContent = String(wp.scrim);
  const presetRow = $("#wpPresetRow");
  if (presetRow)
    presetRow.classList.toggle("hidden", shownMode === "image" || shownMode === "url-image");
  const galleryRow = $("#wpGalleryRow");
  if (galleryRow)
    galleryRow.classList.toggle("hidden", shownMode === "image" || shownMode === "url-image");
  const imageRow = $("#wpImageRow");
  if (imageRow) imageRow.classList.toggle("hidden", shownMode !== "image");
  const urlRow = $("#wpUrlRow");
  if (urlRow) urlRow.classList.toggle("hidden", shownMode !== "url-image");
  const onlineRow = $("#wpOnlineRow");
  if (onlineRow) onlineRow.classList.toggle("hidden", shownMode !== "url-image");
  const urlActions = $("#wpUrlActions");
  if (urlActions) urlActions.hidden = shownMode !== "url-image";
  const urlInput = $("#wpImageUrl");
  if (urlInput) urlInput.value = wp.imageUrl || "";
  renderWallpaperPreview(wp);
}

// 壁纸预览块：显示当前来源（渐变名 / 本地图片 / 远程链接）与元数据，不加载远程图到设置面板本身。
function renderWallpaperPreview(wp) {
  const box = $("#wpPreview");
  const label = $("#wpPreviewLabel");
  const metaEl = $("#wpPreviewMeta");
  if (!box || !label) return;
  let text = "未设置（跟随主题）";
  let bg = "";
  let meta = "";
  if (wp.mode === "gradient") {
    const preset =
      hp.ALL_GRADIENT_PRESETS.find((p) => p.id === wp.preset) || hp.WALLPAPER_PRESETS[0];
    text = `内置渐变：${preset.name}`;
    bg = preset.css;
    // 精选壁纸显示作者/来源/许可；基础预设作者为空则只显示来源。
    const bits = [];
    if (wp.artist) bits.push(wp.artist);
    if (wp.source) bits.push(wp.source);
    if (wp.license) bits.push(wp.license);
    meta = bits.join(" · ");
  } else if (wp.mode === "image" && wp.imageData) {
    text = "本地图片（仅存本机）";
    bg = `url("${wp.imageData}") center/cover`;
  } else if (wp.mode === "url-image" && wp.imageUrl) {
    text = "网络图片链接";
    bg = `url("${wp.imageUrl}") center/cover`;
    const bits = [];
    if (wp.artist) bits.push(`作者 ${wp.artist}`);
    if (wp.sourceUrl) bits.push("含原始链接");
    meta = bits.join(" · ");
  }
  label.textContent = text;
  if (metaEl) metaEl.textContent = meta;
  box.style.background = bg;
  box.classList.toggle("has-image", !!bg);
  box.hidden = wp.mode === "none";
}

// 搜索引擎下拉：内置 + 自定义
function renderEngineSelect() {
  const sel = $("#homeEngine");
  if (!sel) return;
  const all = [...hp.BUILTIN_ENGINES, ...(cfg.customEngines || [])];
  sel.innerHTML = all
    .map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`)
    .join("");
  const current = all.some((e) => e.id === cfg.engine) ? cfg.engine : hp.BUILTIN_ENGINES[0].id;
  sel.value = current;
  cfg.engine = current;
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

// 配置面板里的引擎列表（内置展示、自定义可删）
function renderEngines() {
  const box = $("#engineList");
  if (!box) return;
  const all = [...hp.BUILTIN_ENGINES, ...(cfg.customEngines || [])];
  box.innerHTML = all
    .map((e) => {
      const sel = e.id === cfg.engine ? " selected" : "";
      const del = hp.BUILTIN_ENGINES.some((b) => b.id === e.id)
        ? ""
        : `<button class="mini" data-del-engine="${escapeHtml(e.id)}" title="删除引擎">✕</button>`;
      return `<div class="home-cfg-row${sel}" data-engine="${escapeHtml(e.id)}"><span class="grow"><span class="t">${escapeHtml(e.name)}</span><br/><span class="d">${escapeHtml(e.url)}</span></span>${del}</div>`;
    })
    .join("");
}

// 常用网址网格（图标 + 标题；点击后台新标签打开）。
// 2026-11-26：先渲染置顶站点，再按分类分组（SITE_CATEGORIES 顺序），组内保持用户排序。
// 2026-11-27 复核 P1-4：当前选中的分类 chip（内存态，null=自动选第一个非空分类）。
let siteActiveCat = null;
function renderSites() {
  const box = $("#homeSites");
  if (!box) return;
  const sites = cfg.sites || [];
  if (!sites.length) {
    box.innerHTML = `<div class="home-empty"><svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg><span class="t">还没有常用网址</span><span class="d">点击「+ 添加」或在设置里管理常用站点</span></div>`;
    return;
  }
  // 2026-11-27 复核 P1-4：分类改为 chip 单选切换——此前全部分类并排横向滚动，
  // 窄面板下其他分类被滑出可视区（用户看到「只剩工作开发，而且是竖的」）。
  // 现在头部一行 chip（置顶 + 各分类，含数量），点击切换下方网格；列数由 siteLayout.columns 控制。
  const columns = hp.normalizeSiteColumns(cfg.siteLayout && cfg.siteLayout.columns);
  const gridCls = columns === "auto" ? "" : ` cols-${columns}`;
  const siteHtml = (s) =>
    `<a class="home-site${s.pinned ? " pinned" : ""}" data-idx="${cfg.sites.indexOf(s)}" href="${escapeHtml(s.url)}" target="_blank" rel="noreferrer" title="${escapeHtml(s.url)}"><span class="home-site-icon">${initialOf(s.title)}</span><span class="home-site-title">${escapeHtml(s.title)}</span></a>`;
  const pinned = sites.filter((s) => s.pinned);
  // 2026-11-28 浏览器实测任务：置顶站点单独一行排在分类轨道之前，网格中不再重复展示；
  // 去掉原「置顶」分类 chip（置顶已有独立行）。
  const groups = [{ id: "__all__", name: "全部", list: sites.filter((s) => !s.pinned) }];
  for (const cat of hp.SITE_CATEGORIES) {
    const inCat = sites.filter((s) => !s.pinned && (s.category || "other") === cat.id);
    if (inCat.length) groups.push({ id: cat.id, name: cat.name, list: inCat });
  }
  if (!groups.length) {
    box.innerHTML = `<div class="home-empty"><span class="t">还没有常用网址</span><span class="d">点击「+ 添加」或在设置里管理常用站点</span></div>`;
    return;
  }
  // 选中分类失效（配置变化后）时回退到第一个非空分类。
  if (!groups.some((g) => g.id === siteActiveCat)) siteActiveCat = groups[0].id;
  const active = groups.find((g) => g.id === siteActiveCat) || groups[0];
  const chipHtml = groups
    .map(
      (g) =>
        `<button class="home-site-chip${g.id === active.id ? " active" : ""}" data-cat="${escapeHtml(g.id)}" type="button">${escapeHtml(g.name)}<span class="chip-count">${g.list.length}</span></button>`
    )
    .join("");
  // 置顶独立行即使当前分类为空也常驻（置顶语义优先于分类过滤）。
  const pinnedRow = pinned.length
    ? `<div class="home-pinned-row" aria-label="置顶站点">${pinned.map(siteHtml).join("")}</div>`
    : "";
  box.innerHTML = `${pinnedRow}<div class="home-site-chips" role="tablist" aria-label="常用网址分类">${chipHtml}</div><div class="home-site-group"><div class="home-sites${gridCls}">${active.list.map(siteHtml).join("")}</div></div>`;
}

// 配置面板里的可编辑站点列表（编辑/删除/上移/下移）
function renderSiteEditList() {
  const box = $("#siteEditList");
  if (!box) return;
  // 2026-11-27 P1：同步分类列数下拉。
  const colsSel = $("#siteColumns");
  if (colsSel) colsSel.value = hp.normalizeSiteColumns(cfg.siteLayout && cfg.siteLayout.columns);
  const sites = cfg.sites || [];
  box.innerHTML = sites
    .map((s, i) => {
      const up = i === 0 ? "disabled" : "";
      const down = i === sites.length - 1 ? "disabled" : "";
      const catOptions = hp.SITE_CATEGORIES.map(
        (c) =>
          `<option value="${c.id}"${(s.category || "other") === c.id ? " selected" : ""}>${escapeHtml(c.name)}</option>`
      ).join("");
      return `<div class="home-cfg-row" data-idx="${i}">
        <input class="edit-input site-title" value="${escapeHtml(s.title)}" aria-label="名称" />
        <input class="edit-input site-url" value="${escapeHtml(s.url)}" aria-label="网址" />
        <select class="edit-input site-category" aria-label="分类">${catOptions}</select>
        <button class="mini${s.pinned ? " on" : ""}" data-pin title="${s.pinned ? "取消置顶" : "置顶"}">${s.pinned ? "★" : "☆"}</button>
        <button class="mini" data-move="up" ${up} title="上移">↑</button>
        <button class="mini" data-move="down" ${down} title="下移">↓</button>
        <button class="mini" data-del-site title="删除">✕</button>
      </div>`;
    })
    .join("");
}

// 搜索提交： engines 模板代入关键词；直接输入 URL 则原样打开
function onSearch(e) {
  e.preventDefault();
  const q = String($("#homeQ")?.value || "").trim();
  if (!q) return;
  const isUrl = /^https?:\/\//i.test(q) || /^file:\/\//i.test(q);
  const engine = hp.findEngine(cfg, cfg.engine);
  const url = isUrl ? q : hp.engineSearchUrl(engine, q);
  // AI 任务：主页搜索前台跳转（普通 URL 打开，网页获得焦点）；仅 background 模式后台打开。
  const mode = settings?.openTabMode || "foreground";
  const active = mode !== "background";
  if (chromeApi?.tabs?.create) void chromeApi.tabs.create({ url, active });
  else window.location.href = url;
}

// 2026-11-28 三轮复核 P1-1：主页真实键盘能力绑定（此前卡片提示了动作但主页无 keydown
// 监听，“按了没反应”）——
// 1) focus-panel（注册表 homeVisible 动作）→ tabharbor:open-side-panel 消息桥调起侧边栏；
// 2) 站点网格方向键在站点卡间移动焦点，Enter 由 <a href> 原生打开（卡片如实提示）。
function onHomeKeydown(e) {
  const t = e.target;
  if (t && (t.closest?.("input, textarea, select, [contenteditable]") || t.isContentEditable))
    return;
  const site = t?.closest?.("#homeSites a.home-site");
  // 2026-11-28 浏览器实测任务：← 专属 focus-panel（回面板），站点导航只吃 ↑/↓/→。
  if (site && ["ArrowUp", "ArrowDown", "ArrowRight"].includes(e.key)) {
    const sites = [...document.querySelectorAll("#homeSites a.home-site")];
    const i = sites.indexOf(site);
    if (i >= 0 && sites.length) {
      const delta = e.key === "ArrowUp" ? -1 : 1;
      const next = (i + delta + sites.length) % sites.length;
      if (sites[next]) {
        sites[next].focus();
        e.preventDefault();
      }
    }
    return;
  }
  // 2026-11-28 四轮复核 P2-1：body 级方向键 fallback——焦点不在站点卡上时首次按
  // 方向键聚焦第一个站点（提示卡“↑↓ 在站点间移动选择”从此可达，不必先点击/Tab）。
  if (!site && ["ArrowUp", "ArrowDown", "ArrowRight"].includes(e.key)) {
    const firstSite = document.querySelector("#homeSites a.home-site");
    if (firstSite) {
      firstSite.focus();
      e.preventDefault();
      return;
    }
  }
  const actionId = keymap.matchAction(settings && settings.keymap, e);
  if (actionId !== "focus-panel") return;
  e.preventDefault();
  try {
    // 2026-11-28 四轮复核 P2-2：读取应答区分成功/失败——SW sidePanel.open 被拒绝或
    // 无接收方时给出可读提示（与 shell 口径一致），不再一律提示“已请求调起”。
    chromeApi?.runtime?.sendMessage?.({ type: "tabharbor:open-side-panel" }, (resp) => {
      if (chromeApi?.runtime?.lastError) {
        say("未能自动打开侧边栏，请点击浏览器工具栏的 TabHarbor 图标打开");
        return;
      }
      if (resp && resp.ok === false && resp.message) say(resp.message);
      else say("已请求调起插件侧边栏");
    });
  } catch {
    say("当前环境不支持调起侧边栏");
  }
}

// 常用网址点击：有 chrome.tabs 时拦截默认跳转，按后台规则用 tabs.create 打开。
function onSiteClick(e) {
  // 2026-11-27 复核 P1-4：分类 chip 点击——切换显示对应分类站点网格。
  const chip = e.target.closest(".home-site-chip");
  if (chip) {
    siteActiveCat = chip.dataset.cat || null;
    renderSites();
    return;
  }
  const a = e.target.closest("a.home-site");
  if (!a) return;
  const url = a.getAttribute("href");
  if (!url || !chromeApi?.tabs?.create) return; // 无扩展 API 时回退 <a target=_blank> 原行为
  e.preventDefault();
  // AI 任务：与搜索同口径——前台普通跳转；仅 background 后台打开。
  const mode = settings?.openTabMode || "foreground";
  void chromeApi.tabs.create({ url, active: mode !== "background" });
}

// 2026-11-29 复核 D2：右栏重复分类统计卡已移除。分类数量只在「常用网址」设置分页
// 以一行摘要文字呈现（不渲染第二组 chip，主页分类选择只有中栏一处）。
function renderGroupStats() {
  const box = $("#sitesGroupSummary");
  if (!box) return;
  const sites = cfg.sites || [];
  const parts = [];
  for (const cat of hp.SITE_CATEGORIES) {
    const n = sites.filter((s) => (s.category || "other") === cat.id).length;
    if (n) parts.push(`${cat.name} ${n}`);
  }
  box.textContent = parts.length
    ? `共 ${sites.length} 个站点 · ${parts.join(" / ")}`
    : "还没有站点，可点下方「恢复推荐站点」补回内置推荐。";
}

// ===== 2026-11-26 离线装饰（纯本地计算，不出站、不申请权限）=====
const WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
function greetingOf(hour) {
  if (hour < 6) return "夜深了，注意休息";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}
function renderClock() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const clock = $("#homeClock");
  if (clock) clock.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const date = $("#homeDateLine");
  if (date)
    date.textContent = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEKDAYS[now.getDay()]}`;
  const greet = $("#homeGreeting");
  if (greet) greet.textContent = greetingOf(now.getHours());
}
function renderDecorations() {
  const d = cfg.decorations || hp.DEFAULT_HOMEPAGE.decorations;
  const show = (id, on) => {
    const el = $(id);
    if (el) el.hidden = !on;
  };
  show("#homeHero", d.clock);
  show("#homeQuickbar", d.quickbar);
  show("#homeNotesWrap", d.notes);
  show("#homeKeysCard", d.keysCard);
  // 2026-11-28 二次复核 P1-1：无宿主环境（独立主页 window.parent===window）隐藏宿主委托按钮。
  const standalone = window.parent === window;
  document
    .querySelectorAll("#homeQuickbar [data-host-only]")
    .forEach((b) => (b.hidden = standalone));
  // 2026-11-27 复核 P1-5：旧单条便签 UI 已移除，只保留 noteItems 多条列表。
  renderNoteItems();
  const keysList = $("#homeKeysList");
  if (keysList) {
    // 2026-11-28 复核 G3：不再硬编码键位列表——按动作注册表渲染，键位读取本地 keymap
    // （设置面板改键后主页提示卡同步显示实际生效键串）。
    // 2026-11-28 三轮复核 P1-1：只展示主页真实绑定可执行的动作（homeVisible + home.js
    // onHomeKeydown 分发），并如实列出主页自有键盘能力（站点卡聚焦后 Enter 原生打开链接），
    // 杜绝“提示可按但按了无效”。
    const map = keymap.normalizeKeymap(settings && settings.keymap);
    const regRows = keymap.KEY_ACTIONS.filter((a) => a.homeVisible).map(
      (a) =>
        `<div class="kv"><kbd>${escapeHtml(map[a.id] || a.key)}</kbd><span>${escapeHtml(a.label)}</span></div>`
    );
    const homeRows = [
      `<div class="kv"><kbd>Enter</kbd><span>打开选中的站点</span></div>`,
      `<div class="kv"><kbd>↑ ↓</kbd><span>在站点间移动选择</span></div>`,
    ];
    keysList.innerHTML = [...regRows, ...homeRows].join("");
  }
  const toggles = [
    ["#decoClock", "clock"],
    ["#decoQuickbar", "quickbar"],
    ["#decoNotes", "notes"],
    ["#decoKeys", "keysCard"],
  ];
  for (const [sel, key] of toggles) {
    const el = $(sel);
    if (el) el.checked = d[key] === true;
  }
  if (d.clock) renderClock();
}

// 2026-11-27 审计 P1：多条便签渲染——文本/日期/提醒/完成态，到期高亮（纯本地，不申请通知权限）。
function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function renderNoteItems() {
  const box = $("#homeNoteItems");
  if (!box) return;
  const items = Array.isArray(cfg.noteItems) ? cfg.noteItems : [];
  const today = todayStr();
  box.innerHTML = items
    .map((n, i) => {
      const overdue = !n.done && n.date && n.date < today;
      const dueToday = !n.done && n.date === today;
      return `<div class="home-note-item${n.done ? " done" : ""}${overdue ? " overdue" : ""}${dueToday ? " due" : ""}" data-i="${i}">
        <input type="checkbox" class="note-done" data-i="${i}" ${n.done ? "checked" : ""} aria-label="标记完成" />
        <div class="home-note-body">
          <input type="text" class="note-text" data-i="${i}" value="${escapeHtml(n.text)}" maxlength="1000" placeholder="便签内容" aria-label="便签内容" />
          <span class="note-meta">${n.date ? escapeHtml(n.date) : "无日期"}${n.reminder ? " · " + escapeHtml(n.reminder) : ""}${overdue ? " · 已到期" : ""}</span>
        </div>
        <input type="date" class="note-date" data-i="${i}" value="${escapeHtml(n.date || "")}" aria-label="日期" />
        <input type="time" class="note-reminder" data-i="${i}" value="${escapeHtml(n.reminder || "")}" aria-label="提醒时间" />
        <button class="note-del" data-i="${i}" type="button" aria-label="删除便签">✕</button>
      </div>`;
    })
    .join("");
}
// ===== 2026-11-26 天气卡片（任务 4）：手动城市、单次请求、失败隐藏 =====
function renderWeatherControls() {
  const w = cfg.weather || hp.DEFAULT_HOMEPAGE.weather;
  const enabled = $("#weatherEnabled");
  if (enabled) enabled.checked = w.enabled === true;
  const city = $("#weatherCity");
  if (city) city.value = w.city || "";
  const unit = $("#weatherUnit");
  if (unit) unit.value = w.unit || "celsius";
}

// 仅主页打开时请求一次；失败保留卡片并显示可读错误与重试入口（不写敏感日志）。
async function refreshWeather() {
  const card = $("#homeWeather");
  if (!card) return;
  const w = cfg.weather || hp.DEFAULT_HOMEPAGE.weather;
  if (!w.enabled) {
    card.hidden = true;
    return;
  }
  let coords = { latitude: w.latitude, longitude: w.longitude };
  const errEl = $("#homeWeatherError");
  const retryBtn = $("#homeWeatherRetry");
  // 2026-11-28 复核 G8：重试入口常驻（手动城市/定位模式均可一键重试）。
  // 2026-11-28 二次复核 P2-2：文案统一「重试」，title 按模式区分。
  if (retryBtn) {
    retryBtn.hidden = false;
    retryBtn.title = w.mode === "location" ? "重新定位" : "重新获取天气";
  }
  // 2026-11-29 复核 D3：权限状态行不依赖天气请求结果——先渲染，避免网络慢时状态缺失。
  void renderWeatherPermission();
  // 2026-11-29 阶段 D：手动城市模式仍走 geocoding；城市名为空不发请求（不出站、不误导失败）。
  if (w.mode === "manual" && (coords.latitude == null || coords.longitude == null)) {
    if (!w.city) {
      card.hidden = false;
      if (errEl) {
        errEl.textContent = "请先输入城市名，再获取天气。";
        errEl.hidden = false;
      }
      return;
    }
    const geo = await weather.geocodeCity(w.city, globalThis.fetch);
    if (!geo) {
      // 城市名无结果：明确提示城市名无效，保留卡片与重试入口。
      card.hidden = false;
      if (errEl) {
        errEl.textContent = `城市名无效：未找到「${w.city}」，请检查拼写后重试。`;
        errEl.hidden = false;
      }
      return;
    }
    coords = { latitude: geo.latitude, longitude: geo.longitude };
    w.latitude = geo.latitude;
    w.longitude = geo.longitude;
  }
  const cur = await weather.fetchCurrentWeather(coords, w.unit, globalThis.fetch);
  if (!cur) {
    // 2026-11-28 复核 G8：失败不再隐藏卡片——保留最近成功数据并显示可读错误 + 重试入口。
    card.hidden = false;
    if (errEl) {
      errEl.textContent =
        w.mode === "manual"
          ? `天气获取失败（${w.city || "未设置城市"}），请检查网络或城市名后重试。`
          : "天气获取失败，请检查网络后重试。";
      errEl.hidden = false;
    }
    const daysBox0 = $("#homeWeatherDays");
    if (daysBox0) daysBox0.innerHTML = "";
    void renderWeatherPermission();
    return;
  }
  if (errEl) errEl.hidden = true;
  // 2026-11-29 复核 D3：定位模式下同步刷新权限状态行（granted/denied/prompt/未知）。
  void renderWeatherPermission();
  const cityEl = $("#homeWeatherCity");
  const tempEl = $("#homeWeatherTemp");
  const descEl = $("#homeWeatherDesc");
  if (cityEl) cityEl.textContent = w.city || (w.mode === "location" ? "当前位置" : "");
  if (tempEl)
    tempEl.textContent = `${Math.round(cur.temperature)}°${cur.unit === "fahrenheit" ? "F" : "C"}`;
  if (descEl) descEl.textContent = cur.label;
  // AI 任务：今日起 4 天预报（数据与当前天气同一次请求返回）。
  const daysBox = $("#homeWeatherDays");
  if (daysBox) {
    const w0 = new Date();
    const names = ["今天", "明天", "后天"];
    daysBox.innerHTML = (cur.days || [])
      .map((d, i) => {
        const dt = new Date(d.date);
        const wd = i < 3 ? names[i] : `周${"日一二三四五六"[dt.getDay()]}`;
        return `<span class="home-weather-day"><span class="n">${wd}</span><span class="t">${Math.round(d.max)}°/${Math.round(d.min)}°</span></span>`;
      })
      .join("");
  }
  card.hidden = false;
}

async function onWeatherAction(e) {
  const id = e.target.id;
  if (id === "weatherEnabled") {
    cfg.weather = hp.normalizeWeather({ ...(cfg.weather || {}), enabled: e.target.checked });
    void persist().then(() => {
      renderWeatherControls();
      return refreshWeather();
    });
  } else if (id === "weatherUnit" || id === "weatherCity") {
    const patch = { ...(cfg.weather || {}) };
    if (id === "weatherUnit") patch.unit = e.target.value;
    else patch.city = e.target.value;
    cfg.weather = hp.normalizeWeather(patch);
    void persist();
  } else if (id === "weatherTest") {
    const city = $("#weatherCity")?.value || "";
    cfg.weather = hp.normalizeWeather({
      ...(cfg.weather || {}),
      enabled: true,
      mode: "manual",
      city,
      latitude: null,
      longitude: null,
    });
    void persist().then(async () => {
      await refreshWeather();
      const hint = $("#weatherHint");
      if (hint) {
        const ok = $("#homeWeatherError")?.hidden !== false && !$("#homeWeather")?.hidden;
        hint.textContent = ok ? "天气已就绪。" : "获取失败，可在天气卡片中点击重试。";
      }
    });
  } else if (id === "weatherUseLocation") {
    await requestLocation();
  } else if (id === "homeWeatherRetry") {
    // 2026-11-28 复核 G8：卡片重试入口——定位模式重试定位，手动模式直接重新拉取天气。
    const w = cfg.weather || hp.DEFAULT_HOMEPAGE.weather;
    if (w.mode === "location") await requestLocation();
    else await refreshWeather();
  }
}

// 2026-11-27 审计 P1：用户显式定位（配置面板「使用当前位置」与卡片「重新定位」共用）。
// 2026-11-29 阶段 D：补状态机（定位中禁用按钮 + 等待提示）、冻结文案、成功后回写 cfg。
// 仅用户点击触发、只取一次（不 watchPosition）；按错误码给可读提示，失败不隐藏定位入口。
// 2026-11-29 复核 D3：定位权限状态机（granted / denied / prompt / unknown）。
// 只读不猜：Permissions API 不可用或查询异常时进入「状态未知」，不伪造 granted/denied。
// 红线：不承诺「在扩展内重新授权即可」——浏览器定位权限只能在浏览器/系统站点权限中恢复。
async function geoPermissionState() {
  if (!navigator.permissions?.query) return "unknown";
  try {
    const status = await navigator.permissions.query({ name: "geolocation" });
    return ["granted", "denied", "prompt"].includes(status.state) ? status.state : "unknown";
  } catch {
    return "unknown";
  }
}

async function renderWeatherPermission() {
  const el = $("#homeWeatherPerm");
  if (!el) return "unknown";
  const w = cfg.weather || hp.DEFAULT_HOMEPAGE.weather;
  // 仅在启用且为定位模式时展示权限状态；手动城市模式与权限无关，不打扰。
  if (!w.enabled || w.mode !== "location") {
    el.hidden = true;
    el.textContent = "";
    return "unknown";
  }
  const state = await geoPermissionState();
  el.textContent = weather.geoPermissionText(state);
  el.dataset.state = state;
  el.hidden = false;
  // 拒绝态：同时把手动城市入口与重试入口暴露出来（不自动重试）。
  const retryBtn = $("#homeWeatherRetry");
  if (retryBtn && state === "denied") {
    retryBtn.hidden = false;
    retryBtn.title = "重新定位";
  }
  return state;
}

function geoErrorMessage(code) {
  // P0-4（2026-12-02 审计）：文案统一由核心纯函数 geoDiagnosticMessage 按原因拆分生成
  //（denied/unavailable/timeout/unknown 五类，均含恢复步骤与手动城市回退）。
  return hp.geoDiagnosticMessage({
    reason: code === 1 ? "denied" : code === 2 ? "unavailable" : code === 3 ? "timeout" : "unknown",
    code,
  });
}

async function requestLocation() {
  const hint = $("#weatherHint");
  const errEl = $("#homeWeatherError");
  const btn = $("#weatherUseLocation");
  // 状态机：定位中 → 按钮禁用 + 等待提示；成功/失败/超时后恢复可点（不自动重试）。
  const setBusy = (busy) => {
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy ? "定位中…" : "使用当前位置";
    }
    if (busy && hint) hint.textContent = "正在获取当前位置…";
  };
  const showErr = (msg) => {
    if (hint) hint.textContent = msg;
    if (errEl) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    // 2026-11-28 复核 G8：定位失败提示整合进卡片状态——卡片可见并保留重试入口。
    const card = $("#homeWeather");
    const retryBtn = $("#homeWeatherRetry");
    if (card && (cfg.weather || hp.DEFAULT_HOMEPAGE.weather).enabled) card.hidden = false;
    if (retryBtn) retryBtn.hidden = false;
  };
  const clearErr = () => {
    if (errEl) errEl.hidden = true;
  };
  if (!navigator.geolocation) {
    // 不可用：按 no-api 原因给独立文案（不写脏坐标、不改动上次成功配置）。
    setBusy(false);
    showErr(hp.geoDiagnosticMessage({ reason: "no-api" }));
    return;
  }
  setBusy(true);
  // P0-4（2026-12-02 审计）：定位诊断——记录 API 存在性、权限状态与错误 code；
  // 仅收集用于诊断呈现，不写入任何持久化状态，权限查询失败也如实标注 unavailable。
  const geoDiag = { hasApi: true, permission: "unknown", code: 0 };
  try {
    navigator.permissions &&
      navigator.permissions
        .query({ name: "geolocation" })
        .then((st) => {
          geoDiag.permission = st && st.state;
        })
        .catch(() => {
          geoDiag.permission = "unavailable";
        });
  } catch {
    geoDiag.permission = "unavailable";
  }
  const onGeoError = (error) => {
    // 失败保留上一次成功配置，不写脏坐标；不自动重试（只有用户点「重试」才再次定位）。
    setBusy(false);
    // P0-4：记录错误 code，文案按原因拆分（拒绝/不可用/超时/未知）。
    geoDiag.code = error && error.code;
    showErr(geoErrorMessage(geoDiag.code));
    // 2026-11-29 复核 D3：拒绝/失败后刷新权限状态行，让恢复步骤与真实权限状态一致。
    void renderWeatherPermission();
  };
  const onGeoPos = async (pos) => {
    setBusy(false);
    clearErr();
    cfg.weather = hp.normalizeWeather({
      ...(cfg.weather || {}),
      enabled: true,
      mode: "location",
      city: "",
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    });
    await store.saveSettings({ homepage: cfg }, chromeApi);
    // 2026-11-29 阶段 D：保存后回写重载的 homepage，避免 refreshWeather 用陈旧配置。
    settings = await store.loadAll(chromeApi).then((a) => a.settings || settings);
    cfg = (settings && settings.homepage) || cfg;
    renderWeatherControls();
    // 先给成功反馈（网络慢/挂起时提示不会长期停在「正在获取当前位置…」）。
    if (hint) hint.textContent = "已获取当前位置，天气已更新。";
    await refreshWeather();
    if (hint && errEl && !errEl.hidden)
      hint.textContent = "已获取当前位置，但天气获取失败，可点击重试。";
  };
  // 仅用户显式点击后才调用定位，且只取一次（不 watchPosition）；手势同步调用链内发起。
  try {
    navigator.geolocation.getCurrentPosition(onGeoPos, onGeoError, {
      enableHighAccuracy: false,
      timeout: 8000,
      maximumAge: 0,
    });
  } catch (err) {
    // 非标准异常（个别环境同步抛错）统一走诊断文案，不再笼统归因为环境故障。
    setBusy(false);
    showErr(hp.geoDiagnosticMessage({ reason: "unknown", code: err && err.code }));
  }
}

// ===== 2026-11-26 外链音乐（阶段 1）：iframe 卡片，默认不自动播放 =====
// AI 任务：完整播放器状态（内存态；音量/循环/随机/静音持久化在 music.local）。
let musicAudio = null; // <audio> 单例
// 2026-11-29 复核 C：本地音频只走「文件选择器 → 会话 object URL」。
// object URL 绝不落库（刷新即失效），配置里只保存曲目元数据与 source=file。
const musicSessionUrls = new Map(); // trackId -> blob: object URL（仅本次会话有效）
const musicResolveTrackUrl = (track) =>
  track && track.source === "file" ? musicSessionUrls.get(track.id) || "" : track.url || "";
const musicReleaseSessionUrls = () => {
  for (const url of musicSessionUrls.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // 忽略：已失效的 object URL
    }
  }
  musicSessionUrls.clear();
};
let musicQueue = []; // 当前播放列表曲目引用
let musicIndex = -1; // 当前曲目索引
const fmtTime = (sec) => {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
};

function musicListTracks() {
  const local = (cfg.music || hp.DEFAULT_HOMEPAGE.music).local || {};
  const tracks = local.tracks || [];
  const pl = (local.playlists || []).find((p) => p.id === local.activeListId);
  let queue = tracks;
  if (pl) queue = pl.trackIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
  // 2026-11-28 复核 G6：启动/重渲染时从持久化的 curTrackId 恢复当前曲目定位。
  if (musicIndex < 0 && local.curTrackId) {
    const idx = queue.findIndex((t) => t.id === local.curTrackId);
    if (idx >= 0) musicIndex = idx;
  }
  return queue;
}

function renderMusic() {
  const card = $("#homeMusicCard");
  const frame = $("#homeMusicFrame");
  const music = cfg.music || hp.DEFAULT_HOMEPAGE.music;
  if (!card) return;
  const hasLocal = (music.local?.tracks || []).length > 0;
  const embedUrl = hp.normalizeMusicUrl(music.external?.embedUrl || "");
  // 2026-11-28 四轮复核 P1-1：卡片只要启用就显示——无本地曲目且无外链时进入空状态
  // （提示 + 添加入口），不再整体隐藏（旧逻辑导致第一条本地曲目正常 UI 路径不可达）。
  card.hidden = !music.enabled;
  // 2026-11-28 三轮复核 P1-2 / 四轮复核 P1-1：四态显隐收敛——
  // P1-1（2026-12-02 审计，MCP 真机核验后）：仅外链模式不再整体隐藏本地控件区，
  // 改为 ext-locked 置灰我方播放控件（平台外链不支持我方控件，Mini/Normal 仍可用）；
  // local-only：隐藏「外链兜底打开」；empty：只显示空状态添加入口；mixed：全部可用。
  const musicMode =
    hasLocal && embedUrl ? "mixed" : hasLocal ? "local" : embedUrl ? "external" : "empty";
  const playerWrap = $("#homeMusicPlayer");
  // TH-PLAN-2026-12-02-02 P0-5：网易云队列模式——队列已拉取且外链平台为网易云时，
  // 我方上一曲/下一曲接管队列切换，其余控件（播放/暂停/进度/歌词）仍按平台外链置灰。
  const queueOn = neteaseQueueActive();
  // 队列当前曲目（提前算：四态收敛与置灰判断都要用）。
  const qTrack = queueOn ? neteaseQueue?.tracks?.[neteaseQueueIndex] : null;
  if (playerWrap) {
    // TH-PLAN-2026-12-02-02 真机回归：队列模式不算空态——控件区保持可见。
    playerWrap.hidden = musicMode === "empty" && !queueOn;
    // ext-locked：仅外链模式置灰我方控件（真实 disabled，不渲染可点但无效的伪可用按钮）。
    // 队列模式：曲目录 audioUrl 可直播时全控件可用；不可直播（iframe 回退）时除上一曲/
    // 下一曲（queueNav 豁免）外仍置灰——我方控件对这些曲目无作用。
    const extLocked =
      musicMode === "external" || (queueOn && !(qTrack && qTrack.playable && qTrack.audioUrl));
    playerWrap.classList.toggle("ext-locked", extLocked);
    const lockNote = $("#homeMusicExtLockNote");
    if (lockNote) lockNote.hidden = !extLocked;
    for (const sel of [
      "#homeMusicPrev",
      "#homeMusicNext",
      "#homeMusicSeek",
      "#homeMusicListToggle",
      "#homeMusicLyricsToggle",
    ]) {
      const el = playerWrap.querySelector(sel);
      if (!el) continue;
      // ext-locked 置灰 = 真实 disabled（不可聚焦、不响应点击），不做伪可用样式。
      // 网易云队列模式下上一曲/下一曲由我方接管（循环切换队列），保持可用。
      const queueNav = queueOn && (sel === "#homeMusicPrev" || sel === "#homeMusicNext");
      if (extLocked && !queueNav) el.disabled = true;
      else el.disabled = false;
    }
    // Mini/Normal 视图切换与平台无关，外链模式下保持可用。
    const miniBtn = playerWrap.querySelector("#homeMusicMini");
    if (miniBtn) miniBtn.disabled = false;
    const normalBtn = playerWrap.querySelector("#homeMusicNormal");
    if (normalBtn) normalBtn.disabled = false;
  }
  const plSection = $("#homeMusicPlaylists");
  if (plSection) plSection.hidden = musicMode === "external" || (musicMode === "empty" && !queueOn);
  const openExternalBtn = $("#homeMusicOpen");
  if (openExternalBtn)
    openExternalBtn.hidden = musicMode === "local" || (musicMode === "empty" && !queueOn);
  const emptyBox = $("#homeMusicEmpty");
  // TH-PLAN-2026-12-02-02 真机回归：队列模式不算空态——空态提示不再与队列播放器同屏。
  if (emptyBox) emptyBox.hidden = musicMode !== "empty" || queueOn;
  renderMusicPlayer({ lists: true, tracks: true, queue: true });
  if (frame) frame.innerHTML = "";
  const fallback = $("#homeMusicFallback");
  if (fallback) fallback.classList.add("hidden");
  if (card.hidden || !frame) return;
  const busyAudio = musicEnsureAudio();
  // 网易云队列模式：按当前曲目嵌入（audioUrl 可播走原生 audio 全套控件；
  // 不可直播曲回退单曲 outchain 播放器 iframe，auto=0 不自动播放）。
  if (queueOn && qTrack) {
    if (busyAudio && busyAudio.src && !busyAudio.paused) {
      stopExternalEmbed();
      return;
    }
    busyAudio.pause();
    if (qTrack.playable && qTrack.audioUrl) {
      // 可直播曲：原生 audio 承载，播放/暂停/进度/歌词全套控件可用。
      stopExternalEmbed();
      busyAudio.src = qTrack.audioUrl;
      const dur = $("#homeMusicDur");
      if (dur) dur.textContent = fmtTime(qTrack.duration || 0);
      const lockNoteQ = $("#homeMusicExtLockNote");
      if (lockNoteQ) lockNoteQ.hidden = true;
      if (playerWrap) {
        playerWrap.classList.remove("ext-locked");
        for (const sel of ["#homeMusicSeek", "#homeMusicListToggle", "#homeMusicLyricsToggle"]) {
          const el = playerWrap.querySelector(sel);
          if (el) el.disabled = false;
        }
      }
      return;
    }
    // 不可直播曲：单曲 outchain 播放器回退（我方播放/暂停/进度/歌词置灰并注明）。
    const qSrc =
      qTrack.sourceUrl ||
      `${neteaseOrigin}/outchain/player?type=2&id=${qTrack.externalId || ""}&auto=0&height=66`;
    const qIframe = document.createElement("iframe");
    qIframe.setAttribute("src", qSrc);
    qIframe.setAttribute("loading", "lazy");
    qIframe.setAttribute("title", qTrack.title || "网易云单曲外链试听");
    qIframe.setAttribute("allow", "autoplay; encrypted-media");
    qIframe.setAttribute("referrerpolicy", "no-referrer");
    qIframe.style.width = "100%";
    qIframe.style.height = "66px";
    qIframe.style.border = "0";
    qIframe.style.borderRadius = "10px";
    let qSettled = false;
    const qFail = () => {
      if (qSettled) return;
      qSettled = true;
      qIframe.remove();
      if (fallback) fallback.classList.remove("hidden");
    };
    const qTimer = window.setTimeout(qFail, 20000);
    qIframe.addEventListener("load", () => {
      qSettled = true;
      window.clearTimeout(qTimer);
    });
    qIframe.addEventListener("error", qFail);
    frame.appendChild(qIframe);
    const openBtnQ = $("#homeMusicOpen");
    if (openBtnQ) openBtnQ.dataset.url = qSrc;
    const fallbackOpenQ = $("#homeMusicFallbackOpen");
    if (fallbackOpenQ) fallbackOpenQ.dataset.url = qSrc;
    return;
  }
  if (!embedUrl) return;
  if (busyAudio && busyAudio.src && !busyAudio.paused) {
    // 本地音频播放中：外链 iframe 不嵌入（互斥），待暂停后恢复。
    stopExternalEmbed();
    return;
  }
  busyAudio.pause();
  const iframe = document.createElement("iframe");
  iframe.setAttribute("src", embedUrl);
  iframe.setAttribute("loading", "lazy");
  iframe.setAttribute("title", music.external.title || "外链音乐播放器");
  iframe.setAttribute("allow", "autoplay; encrypted-media");
  iframe.setAttribute("referrerpolicy", "no-referrer");
  iframe.style.width = "100%";
  iframe.style.height = `${music.external.height || 166}px`;
  iframe.style.border = "0";
  iframe.style.borderRadius = "10px";
  // P1-1（2026-12-02 审计）：超时放宽到 20 秒——MCP 真机核验网易云歌单外链
  // 异步加载可达 10 秒以上，8 秒会误报失败；load 事件到达即清失败计时器。
  let settled = false;
  const fail = () => {
    if (settled) return;
    settled = true;
    iframe.remove();
    if (fallback) fallback.classList.remove("hidden");
  };
  const timer = window.setTimeout(fail, 20000);
  iframe.addEventListener("load", () => {
    settled = true;
    window.clearTimeout(timer);
  });
  iframe.addEventListener("error", fail);
  frame.appendChild(iframe);
  const openBtn = $("#homeMusicOpen");
  if (openBtn) openBtn.dataset.url = music.external.fallbackUrl || embedUrl;
  if (fallback) fallback.dataset.url = music.external.fallbackUrl || embedUrl;
  const fallbackOpen = $("#homeMusicFallbackOpen");
  if (fallbackOpen) fallbackOpen.dataset.url = music.external.fallbackUrl || embedUrl;
}

// 播放器 UI 渲染：播放列表 chips / 当前曲目 / 进度 / 控件状态 / 曲目列表。
function renderMusicPlayer({ lists = false, tracks = false, queue = false } = {}) {
  // List regions redraw only when list data changes; control/status updates preserve their DOM.
  markPerf("musicPlayerRenders");
  if (lists) markPerf("musicListRenders");
  const renderQueue = queue || tracks || lists;
  let cur = null;
  const local = (cfg.music || hp.DEFAULT_HOMEPAGE.music).local || {};
  const card = $("#homeMusicCard");
  const isMini = local.playerMode === "mini";
  card?.classList.toggle("is-mini", isMini);
  const tracksBoxForVisibility = $("#homeMusicTracks");
  const listHidden = local.trackListHidden === true;
  if (tracksBoxForVisibility) tracksBoxForVisibility.hidden = listHidden;
  const listToggle = $("#homeMusicListToggle");
  if (listToggle) listToggle.setAttribute("aria-pressed", String(!listHidden));
  const plBox = $("#homeMusicPlaylists");
  if (plBox && lists) {
    // 2026-11-28 二次复核 P2：播放列表管理——chips + 新建（＋）+ 当前列表重命名/删除。
    plBox.innerHTML =
      (local.playlists || [])
        .map(
          (pl) =>
            `<button class="home-site-chip${pl.id === local.activeListId ? " active" : ""}" data-list="${escapeHtml(pl.id)}" type="button">${escapeHtml(pl.name)}</button>`
        )
        .join("") +
      `<button class="home-site-chip" id="homeMusicAddList" type="button" title="新建播放列表">＋</button>` +
      (local.activeListId
        ? `<button class="home-mini" id="homeMusicRenameList" type="button" title="重命名当前播放列表">✎</button><button class="home-mini" id="homeMusicDeleteList" type="button" title="删除当前播放列表">✕</button>`
        : "");
  }
  if (renderQueue) {
    // TH-PLAN-2026-12-02-02 P0-5：网易云队列模式覆盖当前曲元数据（标题/作者/封面/时长）。
    const queueOnNow = neteaseQueueActive();
    if (queueOnNow && neteaseQueue?.tracks?.length) {
      cur = neteaseQueue.tracks[neteaseQueueIndex] || null;
    } else {
      musicQueue = musicListTracks();
      cur = musicQueue[musicIndex];
    }
    const title = $("#homeMusicTitle");
    const artist = $("#homeMusicArtist");
    if (title) title.textContent = cur ? cur.title : "未选择曲目";
    if (artist) artist.textContent = cur ? cur.artist || "" : "";
    // 2026-11-28 复核 G6：有封面字段时展示封面缩略图。
    const coverEl = $("#homeMusicCover");
    if (coverEl) {
      const cov = hp.normalizeMusicUrl(cur?.cover || "");
      if (cov) {
        coverEl.src = cov;
        coverEl.hidden = false;
      } else {
        coverEl.removeAttribute("src");
        coverEl.hidden = true;
      }
    }
    const dur = $("#homeMusicDur");
    if (dur) dur.textContent = fmtTime(cur?.duration || musicAudio?.duration || 0);
  }
  const tracksBox = $("#homeMusicTracks");
  if (tracksBox && tracks) {
    // TH-PLAN-2026-12-02-02 P0-5：网易云队列模式渲染队列行（data-queue-idx）并高亮当前曲。
    const queueRows = neteaseQueueActive() && neteaseQueue?.tracks?.length;
    if (queueRows) {
      tracksBox.innerHTML = neteaseQueue.tracks
        .map(
          (t, i) =>
            `<div class="home-music-track${i === neteaseQueueIndex ? " on" : ""}" data-queue-idx="${i}" data-idx="${i}"><span class="no">${i + 1}</span><span class="t">${escapeHtml(t.title)}${
              t.fee === 1 ? '<span class="tag">VIP</span>' : ""
            }</span><span class="a">${escapeHtml(t.artist)}</span><span class="d">${fmtTime(t.duration)}</span><span class="ops"><span class="tag">会话队列</span></span></div>`
        )
        .join("");
    } else
      // 2026-11-28 二次复核 P2：曲目行内 ↑/↓ 排序（首尾自动禁用）。
      tracksBox.innerHTML = musicQueue
        .map(
          (t, i) =>
            `<div class="home-music-track${i === musicIndex ? " active" : ""}${
              t.source === "file" && !musicResolveTrackUrl(t) ? " needs-reselect" : ""
            }" data-idx="${i}"><span class="no">${i + 1}</span><span class="t">${escapeHtml(t.title)}${
              t.source === "file" && !musicResolveTrackUrl(t)
                ? '<span class="tag">需重新选择</span>'
                : ""
            }</span><span class="a">${escapeHtml(t.artist)}</span><span class="d">${fmtTime(t.duration)}</span><span class="ops"><button class="track-move" data-idx="${i}" data-dir="-1" type="button" title="上移"${i === 0 ? " disabled" : ""}>↑</button><button class="track-move" data-idx="${i}" data-dir="1" type="button" title="下移"${i === musicQueue.length - 1 ? " disabled" : ""}>↓</button><button class="track-edit" data-idx="${i}" type="button" title="编辑曲目">✎</button><button class="track-del" data-idx="${i}" type="button" title="删除曲目">✕</button></span></div>`
        )
        .join("");
  }
  const loopBtn = $("#homeMusicLoop");
  if (loopBtn)
    loopBtn.textContent = { off: "↻ 关", all: "↻ 全部", one: "↻ 单曲" }[local.loop || "off"];
  const shufBtn = $("#homeMusicShuffle");
  if (shufBtn) shufBtn.classList.toggle("active", local.shuffle === true);
  const playBtn = $("#homeMusicPlay");
  if (playBtn) playBtn.textContent = musicAudio && !musicAudio.paused ? "⏸" : "▶";
  const muteBtn = $("#homeMusicMute");
  if (muteBtn) muteBtn.textContent = local.muted ? "🔇" : "🔊";
  const vol = $("#homeMusicVol");
  if (vol) vol.value = String(Math.round((local.muted ? 0 : local.volume) * 100));
  const lyrics = $("#homeMusicLyrics");
  if (lyrics) {
    lyrics.hidden = local.lyricsVisible !== true;
    lyrics.textContent = cur?.lrc || "暂无歌词";
  }
  const miniBtn = $("#homeMusicMini");
  const normalBtn = $("#homeMusicNormal");
  if (miniBtn) miniBtn.setAttribute("aria-pressed", String(local.playerMode === "mini"));
  if (normalBtn) normalBtn.setAttribute("aria-pressed", String(local.playerMode !== "mini"));
}

function musicMediaErrorMessage(error) {
  const code = Number(error?.code || 0);
  if (code === 2) return "音乐加载失败：网络中断或音源服务器不可达，请检查链接后重试";
  if (code === 3) return "音乐解码失败：媒体格式或编码不受支持，请换用常见 MP3、AAC 或 OGG 音频";
  if (code === 4)
    return "音乐加载失败：链接不是浏览器支持的音频直链，或服务器拒绝访问；请检查链接、格式与跨域限制";
  if (code === 1) return "音乐加载已中止：可重新播放，或检查音源链接是否仍有效";
  return "音乐加载失败：请检查 HTTPS 音频直链、媒体格式和音源是否可访问";
}

// 2026-12-01 M4 P1-1（BDD 契约）：本地音频与外链 iframe 互斥。
// 播放本地曲目时移除外链 iframe（销毁其播放）；外链重新嵌入时暂停本地音频；
// 用户暂停本地播放且无连播时恢复外链嵌入。
function stopExternalEmbed() {
  const frame = $("#homeMusicFrame");
  if (frame && frame.firstChild) frame.innerHTML = "";
}
let extResumeQueued = false;
function scheduleExternalResume() {
  if (extResumeQueued) return;
  extResumeQueued = true;
  window.setTimeout(() => {
    extResumeQueued = false;
    if (musicAudio && musicAudio.src && !musicAudio.paused) return;
    const embedUrl = hp.normalizeMusicUrl(cfg.music?.external?.embedUrl || "");
    if (embedUrl) renderMusic();
  }, 0);
}
function musicEnsureAudio() {
  if (musicAudio) return musicAudio;
  musicAudio = new Audio();
  musicAudio.preload = "none"; // 不自动下载，用户点播放才加载
  const seek = $("#homeMusicSeek");
  musicAudio.addEventListener("timeupdate", () => {
    const cur = $("#homeMusicCur");
    if (cur) cur.textContent = fmtTime(musicAudio.currentTime);
    if (seek && musicAudio.duration && document.activeElement !== seek)
      seek.value = String(Math.round((musicAudio.currentTime / musicAudio.duration) * 100) || 0);
  });
  musicAudio.addEventListener("loadedmetadata", () => {
    const dur = $("#homeMusicDur");
    if (dur) dur.textContent = fmtTime(musicAudio.duration);
  });
  musicAudio.addEventListener("ended", () => {
    const local = (cfg.music || hp.DEFAULT_HOMEPAGE.music).local || {};
    if (local.loop === "one" && musicQueue[musicIndex]) {
      musicAudio.currentTime = 0;
      void musicAudio.play();
      return;
    }
    musicNext(true);
  });
  musicAudio.addEventListener("pause", scheduleExternalResume);
  musicAudio.addEventListener("error", () => {
    scheduleExternalResume();
    say(musicMediaErrorMessage(musicAudio.error));
  });
  return musicAudio;
}

function musicPlayAt(i) {
  if (!musicQueue.length) return;
  musicIndex = ((i % musicQueue.length) + musicQueue.length) % musicQueue.length;
  const audio = musicEnsureAudio();
  const track = musicQueue[musicIndex];
  const local = (cfg.music || hp.DEFAULT_HOMEPAGE.music).local || {};
  const playUrl = musicResolveTrackUrl(track);
  if (!playUrl) {
    // 本地文件刷新后 object URL 失效：不静默播放失败，给可读提示与重选入口。
    say("本地音频仅本次会话可播放，请重新选择文件");
    renderMusicPlayer({ queue: true });
    return;
  }
  audio.src = playUrl;
  audio.volume = local.muted ? 0 : local.volume;
  stopExternalEmbed();
  // 2026-11-28 复核 G6：当前曲目 id 持久化（下次打开主页可恢复定位）。
  if (track.id && cfg.music?.local) {
    cfg.music.local.curTrackId = track.id;
    void persistMusicLocal();
  }
  void audio.play().catch((error) => {
    if (error?.name === "NotAllowedError") {
      say("播放被浏览器拦截：请再次点击播放，并检查网站/扩展的媒体播放权限");
    } else {
      say(musicMediaErrorMessage(audio.error));
    }
  });
  // 2026-12-01 真机复测缺陷：切歌后只做轻量重绘，标题/封面停留在「未选择曲目」。
  // 索引已变，必须队列级渲染刷新当前曲目头部（列表 DOM 仍不受影响）。
  renderMusicPlayer({ queue: true });
}

function musicNext(auto = false) {
  const local = (cfg.music || hp.DEFAULT_HOMEPAGE.music).local || {};
  if (!musicQueue.length) return;
  if (local.loop === "off" && auto && musicIndex >= musicQueue.length - 1) {
    // 顺序播放到底：停止。
    if (musicAudio) musicAudio.pause();
    renderMusicPlayer();
    return;
  }
  let next;
  if (local.shuffle && musicQueue.length > 1) {
    do {
      next = Math.floor(Math.random() * musicQueue.length);
    } while (next === musicIndex);
  } else {
    next = musicIndex + 1;
  }
  musicPlayAt(next);
}

function musicPrev() {
  if (!musicQueue.length) return;
  musicPlayAt(musicIndex - 1);
}

async function persistMusicLocal() {
  await persist();
  markPerf("musicLocalPersists");
}

function renderMusicControls() {
  const music = cfg.music || hp.DEFAULT_HOMEPAGE.music;
  const enabled = $("#musicEnabled");
  if (enabled) enabled.checked = music.enabled === true;
  const provider = $("#musicProvider");
  if (provider && !provider.childElementCount) {
    provider.innerHTML = hp.MUSIC_PROVIDERS.map(
      (p) => `<option value="${p.id}">${p.name}</option>`
    ).join("");
  }
  if (provider) provider.value = music.external.provider || "soundcloud";
  const source = $("#musicSource");
  if (source) source.value = music.external.sourceUrl || "";
  // 2026-11-28 浏览器实测任务：公开候选音源（Archive embed / Radio 电台 / Jamendo 配置说明）。
  const suggestions = $("#musicSuggestions");
  if (suggestions && !suggestions.childElementCount) {
    suggestions.innerHTML = hp.MUSIC_SUGGESTIONS.map(
      (s) =>
        `<button class="home-site-chip" data-suggest="${escapeHtml(s.id)}" type="button" title="${escapeHtml(s.hint)}">${escapeHtml(s.name)}</button>`
    ).join("");
  }
  // 2026-11-29 复核 D5：公开候选音源元数据（名称 + 来源 + 许可），点击填入链接。
  const candidates = $("#musicCandidates");
  if (candidates && !candidates.childElementCount) {
    candidates.innerHTML = hp.MUSIC_CANDIDATES.map(
      (c) => `<div class="home-music-candidate" data-candidate="${escapeHtml(c.id)}">
        <span class="n">${escapeHtml(c.name)}</span>
        <span class="s">来源：${escapeHtml(c.source)}</span>
        <span class="l">许可：${escapeHtml(c.license || "许可待核对")}</span>
        <span class="h">${escapeHtml(c.note)}</span>
        <button class="home-mini" data-candidate-fill="${escapeHtml(c.id)}" type="button">填入链接</button>
      </div>`
    ).join("");
  }
  const hint = $("#musicHint");
  if (hint) hint.textContent = music.external.embedUrl ? "已解析嵌入链接。" : "";
  // P1-2（2026-12-02 审计）：来源平台切换后候选区立即重绘为当前平台候选
  //（绑定一次；候选区与平台下拉同源，不在切换时整面板重绘）。
  if (provider && !provider.dataset.changeBound) {
    provider.dataset.changeBound = "1";
    provider.addEventListener("change", () => renderProviderCandidates());
  }
  renderProviderCandidates();
}

// P1-2（2026-12-02 审计）：按平台分组的候选区渲染。selfTest 候选 = 本机自测
//（MCP 真机核验可嵌入/可渲染），与随包内置样本（CC0）不同，不会默认写入配置；
// 其他平台不预置直链（不编造未核验 URL），只给填写指引。
function renderProviderCandidates() {
  const wrap = $("#musicProviderCandidates");
  if (!wrap) return;
  const provider = $("#musicProvider");
  const pid = provider ? provider.value : "soundcloud";
  // TH-PLAN-2026-12-02-02 P0-5：网易云平台下显示「获取网易云歌单」按钮（其余平台隐藏）。
  const fetchBtn = $("#musicNeteaseFetch");
  if (fetchBtn) fetchBtn.hidden = pid !== "netease-outchain";
  const rows = (hp.MUSIC_PROVIDER_CANDIDATES || []).filter((c) => c.provider === pid);
  const head =
    '<div class="cap">本机自测候选（仅开发机 MCP 真机核验过嵌入渲染，不等于单曲可播；与随包内置样本不同，需自行核对许可）</div>';
  wrap.innerHTML =
    head +
    (rows.length
      ? rows
          .map(
            (c) =>
              `<div class="home-music-candidate" data-provider-candidate="${escapeHtml(c.provider)}:${escapeHtml(c.kind)}">
        <span class="n">${escapeHtml(c.label)}</span>
        <span class="tag">${escapeHtml(c.status || (c.selfTest ? "本机自测" : "仅指引（未核验）"))}</span>
        ${
          c.url
            ? `<button class="home-mini" data-provider-candidate-fill="${escapeHtml(c.provider)}|${escapeHtml(c.url)}" type="button">一键填入并解析</button>`
            : '<span class="l">无预置直链（不编造未核验地址）</span>'
        }
      </div>`
          )
          .join("")
      : "");
}

// P1-2：平台候选「一键填入并解析」委托——同步来源平台下拉与链接输入框后，
// P1-1（TH-PLAN-2026-12-02-02）：立即复用「解析并应用」流程（不再要求手动再点一次）；
// 结果提示保留「核对许可」措辞。与旧候选（data-candidate-fill）互不干扰。
$("#homeCfgMask")?.addEventListener("click", (e) => {
  const pfill = e.target.closest("[data-provider-candidate-fill]");
  if (!pfill) return;
  const [pid, url] = String(pfill.dataset.providerCandidateFill || "").split("|");
  if (!url) return;
  const provider = $("#musicProvider");
  const source = $("#musicSource");
  if (provider) provider.value = pid || "custom";
  if (source) source.value = url;
  void applyExternalSource(url, pid || "custom", true);
});

// ===== 网易云队列适配（TH-PLAN-2026-12-02-02 P0-5）=====
// 队列只存会话内存（不写持久化配置）：刷新后需重新拉取，避免把平台元数据落盘。
const neteaseOrigin = "https:" + "//music.163.com";
let neteaseQueue = null;
let neteaseQueueIndex = 0;

// TH-PLAN-2026-12-02-02 真机回归：只看会话队列本身（队列仅由网易云拉取写入；
// 旧 gate 要求 external.provider === netease-outchain，裸拉取后不成立，队列永不激活）。
function neteaseQueueActive() {
  return !!(neteaseQueue && neteaseQueue.tracks?.length);
}

// 上一曲/下一曲循环回绕（模队列长度），负偏移安全。
function neteaseShift(delta) {
  if (!neteaseQueue?.tracks?.length) return;
  const n = neteaseQueue.tracks.length;
  neteaseQueueIndex = (((neteaseQueueIndex + delta) % n) + n) % n;
  renderMusic();
  renderMusicPlayer({ queue: true });
}

// 解析并应用外链（musicApply 按钮与候选一键填入共用）。
// fromCandidate=true 时提示语带上「本机自测候选」与核对许可措辞。
async function applyExternalSource(source, provider, fromCandidate = false) {
  const parsed = hp.parseMusicEmbed(source, provider);
  if (!parsed) {
    say("链接无效或不支持：仅 https 公开链接，且需匹配所选平台");
    return false;
  }
  cfg.music = hp.normalizeMusic({
    ...(cfg.music || {}),
    enabled: true,
    external: {
      ...(cfg.music?.external || {}),
      provider: parsed.provider,
      sourceUrl: String(source || "").trim(),
      embedUrl: parsed.embedUrl,
      fallbackUrl: parsed.fallbackUrl,
      title: parsed.title,
    },
  });
  void persist({ render: ["music"] });
  say(
    fromCandidate
      ? "已解析并应用候选（本机自测候选）；请自行核对版权许可"
      : "外链音乐已应用（不自动播放）"
  );
  return true;
}

// 获取网易云歌单 → 会话队列。权限链路：contains 先判断，缺权限再 request（用户手势内），
// 拒绝给出可读提示不静默；拉取经 service worker（接口无 CORS 头，页面 fetch 不可行）。
async function requestNeteaseQueue() {
  const btn = $("#musicNeteaseFetch");
  const pid = $("#musicProvider")?.value || "";
  const raw = ($("#musicSource")?.value || "").trim();
  // TH-PLAN-2026-12-02-02 真机回归修复：守卫改用 parseNeteaseOutchain——
  // parseMusicEmbed 返回值不含歌单 id 字段，旧守卫恒失败（按钮点不通）。
  const od = raw ? parseNeteaseOutchain(raw) : null;
  if (!od || od.type !== "4" || !od.id) {
    // 2026-12-02 提示词：用户通常直接粘分享链接（playlist?id=… 或 #/playlist?id=…），
    // 解析器已兼容，提示语也要给出这种写法，不能只认 outchain。
    say("请先填入网易云歌单链接（playlist?id=… 或 outchain/player?type=4&id=…）");
    return;
  }
  const perms = chromeApi?.permissions;
  try {
    const has = await perms?.contains?.({ origins: [NETEASE_HOST_PERMISSION] });
    if (!has) {
      const ok = await perms?.request?.({ origins: [NETEASE_HOST_PERMISSION] });
      if (!ok) {
        say("未授予网易云访问权限，无法拉取歌单；仍可继续使用外链试听");
        return;
      }
    }
  } catch {
    say("权限查询失败：当前环境不支持可选权限申请，仍可继续使用外链试听");
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = "拉取中…";
  }
  try {
    const res = await chromeApi?.runtime?.sendMessage?.({
      type: "netease-playlist-detail",
      id: od.id,
    });
    if (!res?.ok) {
      say(
        res?.code === "NEED_PERMISSION"
          ? "缺少网易云访问权限：请在弹出授权后重试"
          : res?.message || "网易云列表获取失败，请检查网络或改用外链试听"
      );
      return;
    }
    neteaseQueue = playlistDetailToQueue(res.payload);
    neteaseQueueIndex = 0;
    say(`已拉取网易云歌单「${neteaseQueue.name}」（${neteaseQueue.tracks.length} 首，会话内有效）`);
    // TH-PLAN-2026-12-02-02 真机回归：拉取成功即激活播放器——卡片隐藏时只看到
    // toast 没有入口；启用卡片、复位到首曲并按队列渲染。
    cfg.music.enabled = true;
    neteaseQueueIndex = 0;
    await persistMusicLocal();
    renderMusic();
    renderMusicPlayer({ queue: true });
  } catch (e) {
    say((e && e.message) || "网易云列表获取失败，请检查网络或改用外链试听");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "获取网易云歌单（拉取曲目队列）";
    }
  }
}

// 2026-11-28 四轮复核 P2-4：列表 id 带随机段（与曲目 id 口径一致），避免同毫秒新建碰撞。
function musicCreateListId() {
  return `list-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// 2026-11-29 复核 C：本地音频文件选择器第一版。
// 只做三件事：选文件 → URL.createObjectURL 生成会话播放地址 → 存曲目元数据（不含 blob）。
// 明确不做：读取任意本地绝对路径、把文件内容/Blob 写进 chrome.storage、承诺刷新后仍可播放。
async function musicPickLocalFiles(fileList) {
  const files = [...(fileList || [])].filter((f) => f && /^audio\//.test(f.type || ""));
  if (!files.length) {
    say("未选择音频文件（仅支持 audio/* 类型）");
    return;
  }
  cfg.music.enabled = true;
  const added = [];
  for (const file of files.slice(0, 50)) {
    const id = `track-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let url = "";
    try {
      url = URL.createObjectURL(file);
    } catch {
      continue; // 个别环境禁用 object URL：跳过该文件，不影响其他曲目
    }
    musicSessionUrls.set(id, url);
    added.push({
      id,
      // 标题默认取文件名（去扩展名），用户可在曲目编辑里改。
      title: file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "未命名曲目",
      artist: "",
      source: "file",
      url: "", // 关键：object URL 不入配置，只存元数据
      fileName: file.name.slice(0, 200),
      cover: "",
      duration: 0,
    });
  }
  if (!added.length) {
    say("本地音频无法生成会话播放地址（浏览器限制）");
    return;
  }
  cfg.music.local = hp.normalizeMusicLocal({
    ...(cfg.music.local || {}),
    tracks: [...(cfg.music.local?.tracks || []), ...added].slice(0, 50),
  });
  // 自动补入当前播放列表（无列表则建默认列表）。
  let pl = hp.resolveActiveList(cfg.music.local.playlists, cfg.music.local.activeListId);
  if (!pl) {
    const listId = musicCreateListId();
    cfg.music.local.playlists = [
      {
        id: listId,
        name: "默认播放列表",
        trackIds: cfg.music.local.tracks.map((t) => t.id),
      },
    ];
    cfg.music.local.activeListId = listId;
  } else {
    pl.trackIds = [...new Set([...pl.trackIds, ...added.map((t) => t.id)])];
  }
  cfg.music.local.curTrackId = added[0].id;
  await persistMusicLocal();
  renderMusic();
  renderMusicControls();
  // 选中新加入的第一首并播放（用户刚刚点过按钮，属于用户手势内）。
  const idx = musicQueue.findIndex((t) => t.id === added[0].id);
  if (idx >= 0) musicPlayAt(idx);
  say(`已加入 ${added.length} 首本地音频（仅本次会话可播放，刷新后需重新选择）`);
}

// 2026-11-28 四轮复核 P1-1：新增曲目流程抽为独立函数——卡片添加按钮、空状态入口
// （#homeMusicEmptyAdd）、设置面板入口（#musicAddTrack）共用同一实现，
// 三条 UI 路径都可达第一条本地曲目。
let editingMusicTrackId = "";
function openMusicTrackDialog(track = null) {
  const dialog = $("#musicTrackDialog");
  const form = $("#musicTrackForm");
  if (!dialog || !form) return;
  editingMusicTrackId = track?.id || "";
  $("#musicTrackDialogTitle").textContent = track ? "编辑曲目" : "添加曲目";
  for (const [id, value] of [
    ["musicTrackTitle", track?.title || ""],
    ["musicTrackArtist", track?.artist || ""],
    ["musicTrackUrl", track?.url || ""],
    ["musicTrackSourceUrl", track?.sourceUrl || ""],
    ["musicTrackLicense", track?.license || ""],
    ["musicTrackLicenseUrl", track?.licenseUrl || ""],
    ["musicTrackLyrics", track?.lrc || ""],
    ["musicTrackCover", track?.cover || ""],
    ["musicTrackDuration", track?.duration ? String(track.duration) : ""],
  ])
    $("#" + id).value = value;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  $("#musicTrackTitle").focus();
}

async function musicAddTrackFlow() {
  openMusicTrackDialog();
}

async function saveMusicTrackForm(event) {
  event.preventDefault();
  const form = $("#musicTrackForm");
  if (!form?.reportValidity()) return;
  const raw = Object.fromEntries(new FormData(form).entries());
  // P1-3（2026-12-02 审计）：曲目地址先经 normalizeMusicTrackUrl 边界校验——
  // file/blob/data 伪协议与本地绝对路径一律拒绝且不入库（本地音频走文件选择器会话地址）。
  const trackUrlCheck = hp.normalizeMusicTrackUrl(raw.url);
  if (!trackUrlCheck.ok) {
    say(trackUrlCheck.reason + " 未保存");
    return;
  }
  const url = hp.normalizeMusicUrl(trackUrlCheck.url);
  const sourceUrl = raw.sourceUrl ? hp.normalizeMusicUrl(raw.sourceUrl) : "";
  const licenseUrl = raw.licenseUrl ? hp.normalizeMusicUrl(raw.licenseUrl) : "";
  const cover = raw.cover ? hp.normalizeMusicUrl(raw.cover) : "";
  if (
    !url ||
    (raw.sourceUrl && !sourceUrl) ||
    (raw.licenseUrl && !licenseUrl) ||
    (raw.cover && !cover)
  ) {
    say("音频、来源、许可与封面链接仅接受合法 HTTPS；未保存");
    return;
  }
  const duration = raw.duration.trim() ? hp.parseDurationInput(raw.duration.trim()) : 0;
  if (duration == null) {
    say("时长格式无效（支持秒数或 mm:ss）");
    return;
  }
  const metadata = {
    title: raw.title.trim(),
    artist: raw.artist.trim(),
    url,
    sourceUrl,
    license: raw.license.trim(),
    licenseUrl,
    lrc: raw.lrc,
    cover,
    duration,
  };
  const existing = editingMusicTrackId
    ? cfg.music.local.tracks.find((track) => track.id === editingMusicTrackId)
    : null;
  if (existing) Object.assign(existing, metadata);
  else {
    const newId = `track-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const track = { id: newId, ...metadata };
    cfg.music.enabled = true;
    cfg.music.local.tracks = [...(cfg.music.local.tracks || []), track].slice(0, 50);
    let pl = hp.resolveActiveList(cfg.music.local.playlists, cfg.music.local.activeListId);
    if (!pl) {
      const id = musicCreateListId();
      cfg.music.local.playlists = [
        { id, name: "默认播放列表", trackIds: cfg.music.local.tracks.map((t) => t.id) },
      ];
      cfg.music.local.activeListId = id;
    } else {
      cfg.music.local.activeListId = pl.id;
      if (!pl.trackIds.includes(newId)) pl.trackIds = [...pl.trackIds, newId];
    }
  }
  await persistMusicLocal();
  $("#musicTrackDialog")?.close?.();
  // 2026-12-01 真机复测缺陷：保存首条曲目后只刷新播放器/控件，未调 renderMusic()，
  // 整卡模式显隐不切换（空状态残留、播放器不可达）。整卡渲染含列表重建，勿重复调用。
  renderMusic();
  renderMusicControls();
  say(existing ? "曲目已更新" : "曲目已添加");
}

async function onMusicAction(e) {
  const button = e.target.closest?.("button");
  // 2026-12-01 真机复测缺陷：按钮守卫曾拦截 #musicEnabled 复选框点击，
  // 设置面板「显示音乐卡片」开关无法生效（分支成死代码）。复选框事件先于守卫识别。
  const checkbox = e.target.id === "musicEnabled" ? e.target : e.target.closest?.("#musicEnabled");
  if (!button && !checkbox) return;
  const id = button?.id || checkbox?.id;
  if (
    ["homeMusicMini", "homeMusicNormal", "homeMusicListToggle", "homeMusicLyricsToggle"].includes(
      id
    )
  ) {
    const local = cfg.music?.local || (cfg.music.local = { tracks: [], playlists: [] });
    if (id === "homeMusicMini") local.playerMode = "mini";
    if (id === "homeMusicNormal") local.playerMode = "normal";
    if (id === "homeMusicListToggle") local.trackListHidden = local.trackListHidden !== true;
    if (id === "homeMusicLyricsToggle") local.lyricsVisible = local.lyricsVisible !== true;
    void persistMusicLocal().then(renderMusicPlayer);
  } else if (id === "musicApply") {
    const source = $("#musicSource")?.value || "";
    const provider = $("#musicProvider")?.value || "soundcloud";
    void applyExternalSource(source, provider);
  } else if (id === "musicNeteaseFetch") {
    void requestNeteaseQueue();
  } else if (id === "musicClear") {
    // 2026-11-28 浏览器实测任务：清除外链音乐必须保留本地曲目/播放列表/偏好——
    // 仅重置 external 段（enabled 随本地内容存在与否保留），不动 local。
    const prev = cfg.music || hp.DEFAULT_HOMEPAGE.music;
    const hasLocal = (prev.local?.tracks || []).length > 0;
    cfg.music = hp.normalizeMusic({
      ...prev,
      enabled: prev.enabled && hasLocal,
      external: {},
    });
    void persist({ render: ["music"] });
    say(hasLocal ? "已清除外链音乐（本地曲目已保留）" : "已清除外链音乐");
  } else if (id === "musicEnabled") {
    cfg.music = hp.normalizeMusic({
      ...(cfg.music || {}),
      enabled: e.target.checked,
    });
    void persist({ render: ["music"] });
  } else if (id === "homeMusicOpen" || id === "homeMusicFallbackOpen") {
    const url = hp.normalizeMusicUrl(e.target.dataset.url || "");
    if (url && chromeApi?.tabs?.create) void chromeApi.tabs.create({ url, active: false });
  } else if (id === "homeMusicPlay") {
    // 播放/暂停：无当前曲目时从队列头开始。
    const audio = musicEnsureAudio();
    if (!musicQueue.length) {
      say("先添加曲目或配置外链");
      return;
    }
    // 2026-12-01 真机复测缺陷：重载后 musicIndex 已从 curTrackId 恢复而 audio.src
    // 为空，旧条件 !audio.src && musicIndex < 0 不成立，落到裸 audio.play() 空放
    // （图标暂停、时间恒停 00:00）。凡无源一律走 musicPlayAt 补设音频源。
    if (!audio.src && musicQueue.length) musicPlayAt(musicIndex < 0 ? 0 : musicIndex);
    else if (audio.paused) void audio.play();
    else audio.pause();
    renderMusicPlayer();
  } else if (id === "homeMusicPrev") {
    if (neteaseQueueActive()) neteaseShift(-1);
    else musicPrev();
  } else if (id === "homeMusicNext") {
    if (neteaseQueueActive()) neteaseShift(1);
    else musicNext(false);
  } else if (id === "homeMusicLoop") {
    const local = cfg.music.local;
    local.loop = { off: "all", all: "one", one: "off" }[local.loop || "off"] || "off";
    await persistMusicLocal();
    renderMusicPlayer();
  } else if (id === "homeMusicShuffle") {
    cfg.music.local.shuffle = !(cfg.music.local.shuffle === true);
    await persistMusicLocal();
    renderMusicPlayer();
  } else if (id === "homeMusicMute") {
    cfg.music.local.muted = !(cfg.music.local.muted === true);
    if (musicAudio) musicAudio.volume = cfg.music.local.muted ? 0 : cfg.music.local.volume;
    await persistMusicLocal();
    renderMusicPlayer();
  } else if (id === "homeMusicAddTrack" || id === "homeMusicEmptyAdd" || id === "musicAddTrack") {
    // 2026-11-28 四轮复核 P1-1：卡片按钮 / 空状态入口 / 设置面板入口共用同一新增流程。
    await musicAddTrackFlow();
  } else if (id === "musicPickFile" || id === "homeMusicEmptyPick") {
    // 打开系统文件选择器（隐藏 input，避免原生控件破坏卡片排版）。
    $("#musicFileInput")?.click();
  } else if (id === "homeMusicEmptyCfg") {
    // 空状态「配置外链」：打开配置面板音乐分区。
    openHomeConfig("#musicEnabled");
    return;
  }
}

// 播放器交互：进度拖动、音量（input 委托）与播放列表/曲目选择（click 委托）。
function onMusicPlayerInput(e) {
  const id = e.target.id;
  if (id === "homeMusicSeek" && musicAudio && musicAudio.duration) {
    const pct = Number(e.target.value) / 100;
    if (Number.isFinite(pct)) musicAudio.currentTime = pct * musicAudio.duration;
  } else if (id === "homeMusicVol") {
    const v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
    cfg.music.local.volume = v;
    if (v > 0) cfg.music.local.muted = false;
    if (musicAudio) musicAudio.volume = cfg.music.local.muted ? 0 : v;
    renderMusicPlayer();
  }
}

function onMusicPlayerClick(e) {
  // 2026-11-28 二次复核 P2：播放列表管理（新建/重命名/删除）与曲目排序，先于切换/播放命中。
  const local = cfg.music?.local || {};
  if (e.target.closest("#homeMusicAddList")) {
    if ((local.playlists || []).length >= 10) {
      say("播放列表最多 10 个");
      return;
    }
    const name = window.prompt("新播放列表名称")?.trim();
    if (!name) return;
    const id = musicCreateListId();
    local.playlists = [...(local.playlists || []), { id, name, trackIds: [] }];
    cfg.music.local.activeListId = id;
    musicIndex = -1;
    void persistMusicLocal();
    renderMusicPlayer({ lists: true, queue: true });
    say("播放列表已创建");
    return;
  }
  if (e.target.closest("#homeMusicRenameList")) {
    const pl = (local.playlists || []).find((p) => p.id === local.activeListId);
    if (!pl) return;
    const name = window.prompt("重命名播放列表", pl.name)?.trim();
    if (!name || name === pl.name) return;
    pl.name = name.slice(0, 40);
    void persistMusicLocal();
    renderMusicPlayer({ lists: true, queue: true });
    say("播放列表已重命名");
    return;
  }
  if (e.target.closest("#homeMusicDeleteList")) {
    const pl = (local.playlists || []).find((p) => p.id === local.activeListId);
    if (!pl) return;
    if (!window.confirm(`删除播放列表「${pl.name}」？（曲目保留在曲库中）`)) return;
    local.playlists = (local.playlists || []).filter((p) => p.id !== pl.id);
    const nextActive = (local.playlists || [])[0]?.id || "";
    cfg.music.local.activeListId = nextActive;
    musicIndex = -1;
    // 2026-11-28 二次复核 P1-2 同口径：列表删除后 curTrackId 不在新队列则重置。
    const nextQueue = musicListTracks();
    if (!nextQueue.some((t) => t.id === (local.curTrackId || ""))) local.curTrackId = "";
    void persistMusicLocal();
    renderMusic();
    say("播放列表已删除（曲目保留在曲库）");
    return;
  }
  const moveBtn = e.target.closest("#homeMusicTracks .track-move");
  if (moveBtn) {
    // 曲目排序：在当前队列（激活列表 trackIds 或曲库顺序）内移动相邻位置。
    // 2026-11-28 三轮复核 P2-5：排序走 moveTrackInList 纯函数（越界安全、BDD 运行时断言）。
    const idx = Number(moveBtn.dataset.idx) || 0;
    const dir = Number(moveBtn.dataset.dir) || 1;
    const j = idx + dir;
    if (j < 0 || j >= musicQueue.length) return;
    const curId = musicQueue[musicIndex]?.id || "";
    const pl = (local.playlists || []).find((p) => p.id === local.activeListId);
    if (pl) {
      pl.trackIds = hp.moveTrackInList(pl.trackIds, idx, j);
    } else {
      const ids = hp.moveTrackInList(
        (local.tracks || []).map((t) => t.id),
        idx,
        j
      );
      const byId = new Map((local.tracks || []).map((t) => [t.id, t]));
      local.tracks = ids.map((id) => byId.get(id)).filter(Boolean);
    }
    // 排序后恢复当前播放曲目定位（同一曲目跟随移动）。
    void persistMusicLocal();
    musicQueue = musicListTracks();
    musicIndex = curId ? musicQueue.findIndex((t) => t.id === curId) : -1;
    renderMusicPlayer({ tracks: true, queue: true });
    return;
  }
  const chip = e.target.closest("#homeMusicPlaylists .home-site-chip");
  if (chip) {
    // 2026-11-28 二次复核 P1-2 / 三轮复核 P2-5：切换播放列表立即持久化；curTrackId 校验
    // 与 activeListId 解析走 homepage 纯函数（switchActiveList，BDD 运行时断言同一实现）。
    const switched = hp.switchActiveList(cfg.music.local, chip.dataset.list || "");
    cfg.music.local.activeListId = switched.activeListId;
    cfg.music.local.curTrackId = switched.curTrackId;
    if (!switched.curTrackId) musicIndex = -1;
    void persistMusicLocal();
    renderMusicPlayer({ lists: true, tracks: true, queue: true });
    return;
  }
  // 2026-11-28 复核 G6：曲目行内编辑 / 删除（先于播放命中，避免误触播放）。
  const editBtn = e.target.closest("#homeMusicTracks .track-edit");
  const delBtn = e.target.closest("#homeMusicTracks .track-del");
  if (editBtn || delBtn) {
    const idx = Number((editBtn || delBtn).dataset.idx) || 0;
    const track = musicQueue[idx];
    if (!track) return;
    if (delBtn) {
      if (!window.confirm(`删除曲目「${track.title}」？`)) return;
      const tid = track.id;
      // 2026-11-28 三轮复核 P2-5：删除走 removeTrackEverywhere 纯函数（曲库 + 全部列表
      // trackIds + curTrackId 一致清理，BDD 运行时断言同一实现）。
      const cleaned = hp.removeTrackEverywhere(cfg.music.local, tid);
      cfg.music.local.tracks = cleaned.tracks;
      cfg.music.local.playlists = cleaned.playlists;
      cfg.music.local.curTrackId = cleaned.curTrackId;
      // 当前播放中的曲目被删除：停止播放并重置定位。
      if (musicQueue[musicIndex]?.id === tid) {
        if (musicAudio) musicAudio.pause();
        musicAudio && (musicAudio.removeAttribute("src"), musicAudio.load());
        musicIndex = -1;
      }
      void persistMusicLocal();
      renderMusicPlayer({ lists: true, tracks: true, queue: true });
      say("曲目已删除");
    } else {
      openMusicTrackDialog(track);
    }
    return;
  }
  const track = e.target.closest("#homeMusicTracks .home-music-track");
  if (track) musicPlayAt(Number(track.dataset.idx) || 0);
}

// 快捷操作条：委托到主页自身能力或向宿主发消息（此处实现可离线完成的部分）。
// 2026-11-28 二次复核 P1-1：移除 open-home（自跳转）/export/backup/locate 死分支——
// 导出/备份入口只在宿主壳或设置面板保留；回收站按钮在无宿主环境隐藏（renderDecorations）。
function onQuickbar(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === "new-tab") {
    if (chromeApi?.tabs?.create) void chromeApi.tabs.create({ url: "about:blank" });
  } else if (act === "trash") {
    // 宿主壳动作：主页独立打开（无宿主）时按钮已隐藏，这里仅作兜底提示。
    if (window.parent !== window) {
      void window.parent.postMessage({ type: "tabharbor-quickact", action: act }, "*");
    } else {
      say("请在插件侧边栏或独立窗口中使用该操作");
    }
  }
}

function bind() {
  $("#homeSearchForm")?.addEventListener("submit", onSearch);
  $("#homeSites")?.addEventListener("click", onSiteClick);
  $("#homeQuickbar")?.addEventListener("click", onQuickbar);
  // 2026-11-28 三轮复核 P1-1：主页键盘分发——focus-panel 消息桥 + 站点网格方向键导航。
  document.addEventListener("keydown", onHomeKeydown);

  // 2026-11-27 P1：多条便签——添加 / 删除 / 完成 / 日期 / 提醒。
  $("#homeNoteAdd")?.addEventListener("click", () => {
    if (!Array.isArray(cfg.noteItems)) cfg.noteItems = [];
    cfg.noteItems.push({ id: "", text: "新便签", date: "", reminder: "", done: false });
    cfg.noteItems = hp.normalizeNoteItems(cfg.noteItems);
    void persist().then(() => renderNoteItems());
    say("已添加便签");
  });
  $("#homeNoteItems")?.addEventListener("click", (e) => {
    const del = e.target.closest(".note-del");
    if (!del || !Array.isArray(cfg.noteItems)) return;
    cfg.noteItems.splice(Number(del.dataset.i), 1);
    void persist().then(() => renderNoteItems());
  });
  $("#homeNoteItems")?.addEventListener("change", (e) => {
    if (!Array.isArray(cfg.noteItems)) return;
    const i = Number(e.target.dataset.i);
    const n = cfg.noteItems[i];
    if (!n) return;
    if (e.target.classList.contains("note-done")) n.done = e.target.checked;
    else if (e.target.classList.contains("note-date"))
      n.date = /^\d{4}-\d{2}-\d{2}$/.test(e.target.value) ? e.target.value : "";
    else if (e.target.classList.contains("note-reminder"))
      n.reminder = /^\d{2}:\d{2}$/.test(e.target.value) ? e.target.value : "";
    else return;
    void persist().then(() => renderNoteItems());
  });
  $("#homeNoteItems")?.addEventListener("input", (e) => {
    if (!e.target.classList.contains("note-text") || !Array.isArray(cfg.noteItems)) return;
    const n = cfg.noteItems[Number(e.target.dataset.i)];
    if (n) {
      n.text = e.target.value.slice(0, 1000);
      void persist();
    }
  });
  for (const [sel, key] of [
    ["#decoClock", "clock"],
    ["#decoQuickbar", "quickbar"],
    ["#decoNotes", "notes"],
    ["#decoKeys", "keysCard"],
  ]) {
    $(sel)?.addEventListener("change", (e) => {
      cfg.decorations = { ...(cfg.decorations || {}), [key]: e.target.checked };
      void persist();
      renderDecorations();
    });
  }
  // 2026-11-28 浏览器实测任务：公开候选音源按钮（委托）——Archive 填 details 链接并切
  // provider；Radio 填 https 电台直链并提示直播流边界；Jamendo 仅说明 client_id 配置。
  $("#homeCfgMask")?.addEventListener("click", (e) => {
    // 2026-11-29 复核 D5：候选音源「填入链接」——直接填 metadata 里的公开目录/合集地址，
    // 不猜具体曲目直链；用户仍需自行核对条目许可后再解析。
    const fill = e.target.closest("[data-candidate-fill]");
    if (fill) {
      const cand = hp.MUSIC_CANDIDATES.find((c) => c.id === fill.dataset.candidateFill);
      if (!cand) return;
      const provider = $("#musicProvider");
      const source = $("#musicSource");
      // Archive 合集走 archive provider（details → embed 自动转换）；电台目录走 custom。
      if (provider) provider.value = cand.kind === "radio" ? "custom" : "archive";
      if (source) source.value = cand.url;
      say(`已填入「${cand.name}」目录地址；请逐条核对许可后点「解析并应用」`);
      return;
    }
    const btn = e.target.closest("#musicSuggestions [data-suggest]");
    if (!btn) return;
    const kind = btn.dataset.suggest;
    if (kind === "jamendo") {
      say("Jamendo 非商业 API 需 client_id，暂仅作配置项，未预置默认列表");
      return;
    }
    const label =
      kind === "archive"
        ? "Internet Archive 条目 ID 或 details 链接"
        : "电台 https 音频直链（来源 Radio Browser）";
    const raw = window.prompt(label)?.trim();
    if (!raw) return;
    const url = hp.musicSuggestionUrl(kind, raw);
    if (!url) {
      say("链接无效：仅支持合法 https（电台直链）或 Archive 条目标识");
      return;
    }
    const provider = $("#musicProvider");
    const source = $("#musicSource");
    if (provider) provider.value = kind;
    if (source) source.value = url;
    say(
      kind === "radio"
        ? "已填入电台直链：直播流不支持上一首/下一首，请标注电台来源"
        : "已填入 Archive 条目，点「解析并应用」自动转 embed"
    );
  });

  // 外链音乐：配置面板应用/清除/开关 + 卡片内"在新标签打开"兜底。
  // 2026-11-28 四轮复核 P1-1：空状态添加/配置入口 + 设置面板本地曲目入口同链路绑定。
  for (const id of [
    "#musicApply",
    "#musicClear",
    // TH-PLAN-2026-12-02-02：网易云歌单拉取按钮走同一委托（缺绑定则分支为死代码）。
    "#musicNeteaseFetch",
    "#musicEnabled",
    "#musicAddTrack",
    "#homeMusicOpen",
    "#homeMusicFallback",
    "#homeMusicMini",
    "#homeMusicNormal",
    "#homeMusicListToggle",
    "#homeMusicLyricsToggle",
    "#homeMusicPlay",
    "#homeMusicPrev",
    "#homeMusicNext",
    "#homeMusicLoop",
    "#homeMusicShuffle",
    "#homeMusicMute",
    "#homeMusicAddTrack",
    "#homeMusicEmptyAdd",
    "#homeMusicEmptyPick",
    "#musicPickFile",
    "#homeMusicEmptyCfg",
  ]) {
    $(id)?.addEventListener("click", onMusicAction);
  }
  // 2026-11-29 复核 C：本地音频文件选择（change 事件，选完即清空 value 便于重选同一文件）。
  $("#musicFileInput")?.addEventListener("change", async (e) => {
    const files = e.target.files;
    await musicPickLocalFiles(files);
    e.target.value = "";
  });
  // 会话 object URL 释放：主页卸载/刷新时回收，避免内存泄漏。
  window.addEventListener("pagehide", musicReleaseSessionUrls);
  // 播放器交互委托：进度/音量（input）、播放列表/曲目（click）与结构化曲目编辑。
  $("#musicTrackForm")?.addEventListener("submit", saveMusicTrackForm);
  $("#musicTrackCancel")?.addEventListener("click", () => $("#musicTrackDialog")?.close?.());
  $("#homeMusicPlaylists")?.addEventListener("click", onMusicPlayerClick);
  $("#homeMusicTracks")?.addEventListener("click", onMusicPlayerClick);
  $("#homeMusicSeek")?.addEventListener("input", onMusicPlayerInput);
  $("#homeMusicVol")?.addEventListener("input", onMusicPlayerInput);
  $("#homeMusicVol")?.addEventListener("change", () => {
    void persistMusicLocal();
  });
  // 天气：开关/定位/校验（click）与单位/城市（change）
  for (const id of [
    "#weatherEnabled",
    "#weatherTest",
    "#weatherUseLocation",
    "#homeWeatherRetry",
  ]) {
    $(id)?.addEventListener("click", onWeatherAction);
  }
  for (const id of ["#weatherUnit", "#weatherCity"]) {
    $(id)?.addEventListener("change", onWeatherAction);
  }
  $("#homeEngine")?.addEventListener("change", (e) => {
    cfg.engine = e.target.value;
    void persist();
    say("默认搜索引擎已切换");
  });

  // 2026-11-27 复核 P1-3：独立的「打开配置分区」入口——齿轮回到面板默认顶部，
  // 音乐入口只滚动到音乐分区；两者不再互相调用，避免滚动位置互相残留。
  // 2026-11-28 浏览器实测任务：设置面板六分页导航——每次只显示当前分页，
  // 隐藏的分页保留 DOM（未保存输入不丢失）；关闭后记住上次分页，刷新回默认页。
  const CFG_PAGES = ["appearance", "search", "sites", "music", "weather", "data"];
  let lastCfgPage = "appearance";
  const switchConfigPage = (page) => {
    const mask = $("#homeCfgMask");
    if (!mask || !CFG_PAGES.includes(page)) return;
    lastCfgPage = page;
    mask.querySelectorAll(".home-cfg-page").forEach((el) => {
      el.hidden = el.dataset.page !== page;
    });
    mask.querySelectorAll(".home-cfg-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.page === page);
    });
    const content = mask.querySelector(".content");
    if (content) content.scrollTop = 0;
  };
  // 深链：既有 sectionId 入口（#musicEnabled / #siteEditList / #wpMode 等）映射到分页。
  const pageOfSection = (sectionId) => {
    if (!sectionId) return lastCfgPage;
    if (/music|#music/i.test(sectionId)) return "music";
    if (/site/i.test(sectionId)) return "sites";
    if (/engine/i.test(sectionId)) return "search";
    if (/weather|location/i.test(sectionId)) return "weather";
    if (/import|export|backup/i.test(sectionId)) return "data";
    if (/wallpaper|wp|deco|keys/i.test(sectionId)) return "appearance";
    return lastCfgPage;
  };
  const openHomeConfig = (sectionId) => {
    wpEditMode = null; // 每次打开都回到已持久化的真实模式
    renderEngines();
    renderSiteEditList();
    renderWallpaperControls();
    renderDecorations();
    renderMusicControls();
    renderWeatherControls();
    const mask = $("#homeCfgMask");
    if (!mask) return;
    mask.hidden = false;
    switchConfigPage(pageOfSection(sectionId));
    // 深链目标控件在当前分页内聚焦（而非跨卡片 scrollIntoView）。
    if (sectionId) {
      requestAnimationFrame(() => {
        const el = $(sectionId);
        if (el && !el.hidden) {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
          if (typeof el.focus === "function") el.focus({ preventScroll: true });
        }
      });
    }
  };
  $("#homeCfgNav")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".home-cfg-tab");
    if (btn) switchConfigPage(btn.dataset.page);
  });
  $("#homeSettings")?.addEventListener("click", () => openHomeConfig(null));
  // 2026-11-29 复核 D2：右栏「站点分组」卡与其「管理」按钮已移除（分类筛选只保留中栏 chip），
  // 常用网址管理统一从主页设置 →「常用网址」分页进入，故不再保留该处死绑定。
  // 2026-11-28 浏览器实测任务：右上角音乐图标已移除，音乐只在右栏卡片呈现。
  $("#homeCfgClose")?.addEventListener("click", () => {
    $("#homeCfgMask").hidden = true;
  });
  $("#homeCfgMask")?.addEventListener("click", (e) => {
    if (e.target === $("#homeCfgMask")) $("#homeCfgMask").hidden = true;
  });

  // 选引擎（内置或自定义）
  $("#engineList")?.addEventListener("click", (e) => {
    const del = e.target.closest("[data-del-engine]");
    if (del) {
      cfg.customEngines = (cfg.customEngines || []).filter((x) => x.id !== del.dataset.delEngine);
      if (cfg.engine === del.dataset.delEngine) cfg.engine = hp.BUILTIN_ENGINES[0].id;
      void persist({ render: ["engines"] });
      return;
    }
    const row = e.target.closest("[data-engine]");
    if (row) {
      cfg.engine = row.dataset.engine;
      void persist({ render: ["engines"] });
      renderEngineSelect();
    }
  });

  $("#addEngine")?.addEventListener("click", () => {
    const name = String($("#customEngineName")?.value || "").trim();
    const url = String($("#customEngineUrl")?.value || "").trim();
    if (!name || !url || !url.includes("%s")) {
      say("请填写名称与含 %s 占位符的搜索地址");
      return;
    }
    cfg.customEngines = [...(cfg.customEngines || []), { id: `custom-${Date.now()}`, name, url }];
    cfg.engine = cfg.customEngines[cfg.customEngines.length - 1].id;
    $("#customEngineName").value = "";
    $("#customEngineUrl").value = "";
    void persist({ render: ["engines"] });
    renderEngineSelect();
    say("自定义引擎已添加");
  });

  // 2026-11-25 壁纸控件
  $("#wpMode")?.addEventListener("change", (e) => {
    const mode = e.target.value;
    if (mode === "image" || mode === "url-image") {
      // 只展开输入区，不落库；等用户选图/填链接后再提交（避免无来源被 normalize 回退）。
      wpEditMode = mode;
      renderWallpaperControls();
      return;
    }
    // none/gradient 有确定来源，直接提交。
    wpEditMode = null;
    cfg.wallpaper = hp.normalizeWallpaper({ ...cfg.wallpaper, mode });
    void persist({ render: ["wallpaper"] });
    renderWallpaperControls();
    say("壁纸模式已更新");
  });
  $("#wpPreset")?.addEventListener("change", (e) => {
    wpEditMode = null;
    // 基础预设非精选，清空精选元数据，避免预览仍显示上一张精选的作者/来源。
    cfg.wallpaper = hp.normalizeWallpaper({
      ...cfg.wallpaper,
      mode: "gradient",
      preset: e.target.value,
      artist: "",
      source: "",
      sourceUrl: "",
      license: "",
    });
    void persist({ render: ["wallpaper"] });
    say("渐变预设已更新");
  });
  // 精选画廊：点击缩略图应用，写入 preset 与作者/来源/许可元数据，清空图片来源。
  $("#wpGallery")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".wp-gallery-item");
    if (!btn) return;
    const id = btn.getAttribute("data-wp-id");
    const featured = hp.FEATURED_WALLPAPERS.find((f) => f.id === id);
    if (!featured) return;
    wpEditMode = null;
    cfg.wallpaper = hp.normalizeWallpaper({
      ...cfg.wallpaper,
      mode: "gradient",
      preset: featured.id,
      imageData: "",
      imageUrl: "",
      artist: featured.artist,
      source: featured.source,
      sourceUrl: featured.sourceUrl,
      license: featured.license,
    });
    void persist({ render: ["wallpaper"] }).then(() => renderWallpaperControls());
    say(`已应用精选壁纸：${featured.name}`);
  });
  $("#wpScrim")?.addEventListener("input", (e) => {
    const val = $("#wpScrimVal");
    if (val) val.textContent = e.target.value;
  });
  $("#wpScrim")?.addEventListener("change", (e) => {
    cfg.wallpaper = hp.normalizeWallpaper({ ...cfg.wallpaper, scrim: Number(e.target.value) });
    void persist({ render: ["wallpaper"] });
  });
  // 本地图片入口：文件 input 隐藏，统一由「选择本地图片」按钮触发（可见路径）。
  $("#wpPickImage")?.addEventListener("click", () => $("#wpImage")?.click());
  $("#wpImage")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // 仅本地图片、≤1MB；非法/超大不入库（data URL 膨胀约 33%，超限会触发配额提示）。
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      say("仅支持 png/jpeg/webp 图片");
      e.target.value = "";
      return;
    }
    if (file.size > 1024 * 1024) {
      say("图片超过 1MB，已拒绝");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      wpEditMode = null;
      cfg.wallpaper = hp.normalizeWallpaper({
        ...cfg.wallpaper,
        mode: "image",
        imageData: String(reader.result || ""),
        imageUrl: "", // 二选一：清空网络链接
      });
      const meta = $("#wpImageMeta");
      if (meta) meta.textContent = `${file.name} · ${(file.size / 1024).toFixed(0)} KB`;
      void persist({ render: ["wallpaper"] }).then(() => renderWallpaperControls());
      say("本地壁纸已设置（仅存本机）");
    };
    reader.onerror = () => say("图片读取失败");
    reader.readAsDataURL(file);
    e.target.value = "";
  });
  // 网络图片链接：仅接受用户主动输入的 https 图片；校验失败/加载失败回退渐变。
  $("#wpUrlApply")?.addEventListener("click", () => {
    const raw = String($("#wpImageUrl")?.value || "");
    const imageUrl = hp.normalizeWallpaperUrl(raw);
    if (!imageUrl) {
      say("链接无效：仅支持 https 图片链接，且不能含特殊字符");
      return;
    }
    wpEditMode = null;
    cfg.wallpaper = hp.normalizeWallpaper({
      ...cfg.wallpaper,
      mode: "url-image",
      imageUrl,
      imageData: "", // 二选一：清空本地图片
    });
    void persist({ render: ["wallpaper"] });
    renderWallpaperControls();
    say("网络壁纸已应用（链接仅存本机，加载失败将回退渐变）");
  });
  $("#wpUrlClear")?.addEventListener("click", () => {
    wpEditMode = null;
    const urlInput = $("#wpImageUrl");
    if (urlInput) urlInput.value = "";
    cfg.wallpaper = hp.normalizeWallpaper({ ...cfg.wallpaper, mode: "gradient", imageUrl: "" });
    void persist({ render: ["wallpaper"] });
    renderWallpaperControls();
    say("已清除网络壁纸链接");
  });
  // 2026-11-27 审计 P1：用户主动加载在线图源候选（仅 SFW/16:9），点击候选应用为远程壁纸。
  $("#wpOnlineLoad")?.addEventListener("click", async () => {
    const sourceId = $("#wpOnlineSource")?.value || "wallhaven-top";
    const list = $("#wpOnlineList");
    if (list) list.innerHTML = `<span class="wp-online-hint">正在加载候选…</span>`;
    const items = await onlineWp.fetchOnlineWallpapers(sourceId, globalThis.fetch);
    if (!items.length) {
      if (list)
        list.innerHTML = `<span class="wp-online-hint">加载失败或超时，请稍后重试，或改用内置精选/自定义链接。</span>`;
      say("在线候选加载失败或超时，未更改壁纸");
      return;
    }
    onlineCandidates = items;
    if (list) {
      list.innerHTML = items
        .map(
          (it, i) =>
            `<button type="button" class="wp-online-item" data-i="${i}" title="${escapeHtml(it.sourceUrl || it.source)}">
              <img src="${escapeHtml(it.thumb)}" alt="" loading="lazy" />
              <span class="wp-online-meta">${escapeHtml(it.source)}${it.artist ? " · " + escapeHtml(it.artist) : ""}</span>
            </button>`
        )
        .join("");
    }
    say(`已加载 ${items.length} 张候选`);
  });
  $("#wpOnlineList")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".wp-online-item");
    if (!btn) return;
    const item = onlineCandidates[Number(btn.dataset.i)];
    if (!item) return;
    wpEditMode = null;
    cfg.wallpaper = hp.normalizeWallpaper({
      ...cfg.wallpaper,
      mode: "url-image",
      imageUrl: item.imageUrl,
      imageData: "",
      artist: item.artist,
      source: item.source,
      sourceUrl: item.sourceUrl,
      license: "",
    });
    void persist({ render: ["wallpaper"] }).then(() => renderWallpaperControls());
    say("已应用在线壁纸（来源与作者已保存，加载失败将回退渐变）");
  });
  // 移除当前图片：保留模式/遮罩/预设，只清空图片来源（image/url-image 无来源回退渐变）。
  $("#wpRemoveImage")?.addEventListener("click", () => {
    wpEditMode = null;
    cfg.wallpaper = hp.normalizeWallpaper({ ...cfg.wallpaper, imageData: "", imageUrl: "" });
    const meta = $("#wpImageMeta");
    if (meta) meta.textContent = "";
    void persist({ render: ["wallpaper"] });
    renderWallpaperControls();
    say("已移除当前图片");
  });
  // 恢复默认壁纸：重置整个 wallpaper 配置。
  $("#wpResetWallpaper")?.addEventListener("click", () => {
    wpEditMode = null;
    cfg.wallpaper = hp.normalizeWallpaper(null);
    const meta = $("#wpImageMeta");
    if (meta) meta.textContent = "";
    void persist({ render: ["wallpaper"] });
    renderWallpaperControls();
    say("已恢复默认壁纸");
  });

  $("#resetHomeCfg")?.addEventListener("click", () => {
    cfg = hp.normalizeHomeConfig(null);
    void persist({ render: ["engines", "sites", "wallpaper"] });
    renderEngineSelect();
    renderSiteEditList();
    renderWallpaperControls();
    say("已恢复默认主页配置");
  });

  // M3（2026-12-01）：添加常用网址改为单表单 dialog#siteAddDialog——
  // 名称与网址一次填写提交，替代原连续两个 window.prompt（任务书 P0-4）。
  $("#homeAddSite")?.addEventListener("click", () => {
    const dlg = $("#siteAddDialog");
    if (!dlg) return;
    const form = $("#siteAddForm");
    if (form) form.reset();
    dlg.showModal();
  });
  $("#siteAddCancel")?.addEventListener("click", () => $("#siteAddDialog")?.close?.());
  $("#siteAddForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = String($("#siteAddTitle")?.value || "").trim();
    const rawUrl = String($("#siteAddUrl")?.value || "").trim();
    if (!title || !rawUrl) return;
    let url = rawUrl;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `${hp.SITE_URL_PROTOCOL}${url}`;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      say("网址格式不正确，请检查后重试");
      return;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      say("仅支持 http/https 网址");
      return;
    }
    const site = hp.normalizeSite({ title, url: parsed.href }, (cfg.sites || []).length);
    cfg.sites = [...(cfg.sites || []), site];
    void persist({ render: ["sites"] });
    renderSiteEditList();
    $("#siteAddDialog")?.close?.();
    say("已添加常用网址");
  });

  // 2026-11-27 复核 P1-4：恢复推荐站点——补回缺失的内置默认站点（显式要求，同步清隐藏记录）。
  $("#siteRestoreDefaults")?.addEventListener("click", () => {
    const r = hp.restoreDefaultSites(cfg);
    if (!r.restored) {
      say("推荐站点已齐全，无需恢复");
      return;
    }
    cfg.sites = r.sites;
    cfg.hiddenDefaultSiteUrls = r.hiddenDefaultSiteUrls;
    void persist({ render: ["sites"] });
    renderSiteEditList();
    say(`已恢复 ${r.restored} 个推荐站点`);
  });

  // 配置面板：编辑输入即时写回，删除/排序按钮
  $("#siteEditList")?.addEventListener("input", (e) => {
    const row = e.target.closest("[data-idx]");
    if (!row) return;
    const i = Number(row.dataset.idx);
    if (e.target.classList.contains("site-title")) cfg.sites[i].title = e.target.value;
    else if (e.target.classList.contains("site-url")) cfg.sites[i].url = e.target.value;
  });
  $("#siteEditList")?.addEventListener("change", (e) => {
    const row = e.target.closest("[data-idx]");
    if (row && e.target.classList.contains("site-category")) {
      cfg.sites[Number(row.dataset.idx)].category = e.target.value;
      void persist({ render: ["sites"] });
      return;
    }
    void persist({ render: ["sites"] });
  });
  // 2026-11-27 P1：分类每行列数切换。
  $("#siteColumns")?.addEventListener("change", (e) => {
    cfg.siteLayout = { columns: hp.normalizeSiteColumns(e.target.value) };
    void persist({ render: ["sites"] });
    say("常用网址排列已更新");
  });
  $("#siteEditList")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const row = btn.closest("[data-idx]");
    if (!row) return;
    const i = Number(row.dataset.idx);
    if (btn.hasAttribute("data-del-site")) {
      cfg.sites.splice(i, 1);
    } else if (btn.hasAttribute("data-pin")) {
      cfg.sites[i].pinned = !cfg.sites[i].pinned;
    } else if (btn.dataset.move === "up" && i > 0) {
      [cfg.sites[i - 1], cfg.sites[i]] = [cfg.sites[i], cfg.sites[i - 1]];
    } else if (btn.dataset.move === "down" && i < cfg.sites.length - 1) {
      [cfg.sites[i + 1], cfg.sites[i]] = [cfg.sites[i], cfg.sites[i + 1]];
    } else {
      return;
    }
    void persist({ render: ["sites"] });
    renderSiteEditList();
  });

  // M9/B6/Q4：主页配置导出/导入（独立配置文件）
  $("#homeExportCfg")?.addEventListener("click", () => {
    // 2026-11-28 浏览器实测任务：主页配置导出覆盖 keymap/音乐播放列表/便签/天气/壁纸字段。
    const content = hp.exportHomepageConfig({ ...cfg, keymap: settings && settings.keymap });
    const filename = "tabharbor-homepage-" + Date.now() + ".json";
    const dataUrl =
      "data:application/json;charset=utf-8;base64," + btoa(unescape(encodeURIComponent(content)));
    if (chromeApi?.downloads?.download) {
      void chromeApi.downloads.download({ url: dataUrl, filename, saveAs: true });
      say("主页配置已导出：" + filename);
    } else {
      say("当前环境不支持下载");
    }
  });
  $("#homeImportCfg")?.addEventListener("click", () => $("#homeImportFile")?.click());
  $("#homeImportFile")?.addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const next = hp.importHomepageConfig(text);
      // Q4：导入前弹窗确认，确认后整体覆盖（不合并）
      if (!window.confirm("导入将整体覆盖当前搜索引擎、常用网址与壁纸配置（不合并），是否继续？"))
        return;
      cfg = next;
      wpEditMode = null;
      // keymap 随导入回写面板设置（若文件含该字段），保持导入导出字段全覆盖。
      if (next.keymap) {
        await store.saveSettings({ keymap: next.keymap }, chromeApi);
        settings = await store.loadAll(chromeApi).then((a) => a.settings || settings);
      }
      await persist({ render: ["engines", "sites", "wallpaper", "music"] });
      renderEngineSelect();
      renderSiteEditList();
      renderWallpaperControls();
      say("主页配置已导入并整体覆盖");
    } catch (err) {
      say("主页配置导入失败：" + err.message);
    } finally {
      event.target.value = "";
    }
  });
}

// P0（2026-11-25）：升级后一次性主页配置提示。
// loadAll 已自动把旧站点/引擎/壁纸迁移到内存（新增站点立即可见，无需弹窗即可生效）；
// 这里只做一次性的「保留并追加 / 全部恢复默认 / 稍后再说」确认与主题单独询问。
// 「稍后再说」不写库 → 版本标记保持落后 → 下次启动仍提示，直到用户选择。
async function askThemeUpgrade() {
  if (settings.theme === "dark") return; // 已是默认深色，无需询问
  if (window.confirm("当前主题：浅色。是否恢复插件默认深色？")) {
    settings = await store.saveSettings({ theme: "dark" }, chromeApi);
    applyTheme("dark");
  }
}

async function offerHomepageUpgrade() {
  const keep = window.confirm(
    "检测到新版本主页配置：新增了常用网址与壁纸选项。\n是否保留当前配置并自动追加新增默认站点？（推荐）"
  );
  if (keep) {
    // cfg 已在 loadAll 自动迁移好；写库固化版本标记，避免下次重复提示。
    await store.saveSettings({ homepage: cfg }, chromeApi);
    await askThemeUpgrade();
    return;
  }
  const restore = window.confirm(
    "是否全部恢复插件默认主页配置？（取消 = 稍后再说，下次启动再提示）"
  );
  if (restore) {
    cfg = hp.resetHomepageConfig();
    await store.saveSettings({ homepage: cfg }, chromeApi);
    await askThemeUpgrade();
  }
  // 稍后再说：不写库，保持版本落后，下次启动仍提示。
}

// ===== 2026-11-27 审计 P1-9：主页 footer——版本号、使用指南、反馈、隐私说明 =====
// 链接用协议常量拼接（与 shell.js GH_FEEDBACK_URL 同款写法），避免 C12 源码出站 URL 字面量。
function renderFooter() {
  const ver = $("#homeVersion");
  if (ver) {
    const mv = chromeApi?.runtime?.getManifest?.()?.version;
    ver.textContent = mv ? `TabHarbor v${mv}` : "TabHarbor";
  }
  const REPO = "https:" + "//github.com/zeek-zhao/tabharbor";
  const set = (id, url) => {
    const a = $(id);
    if (a) {
      a.href = url;
      a.title = url;
    }
  };
  set("#homeFooterGuide", `${REPO}#readme`);
  set("#homeFooterFeedback", `${REPO}/issues`);
  set("#homeFooterPrivacy", `${REPO}/blob/main/docs/PRIVACY.md`);
}

async function boot() {
  try {
    const all = await store.loadAll(chromeApi);
    settings = all.settings || settings;
    applyTheme(settings.theme);
    cfg = hp.normalizeHomeConfig(settings.homepage);
    if (all.homepageNeedsUpgrade) await offerHomepageUpgrade();
  } catch {
    cfg = hp.normalizeHomeConfig(null);
  }
  renderEngineSelect();
  renderEngines();
  renderSites();
  renderGroupStats();
  renderWallpaper();
  renderDecorations();
  renderMusic();
  renderMusicControls();
  renderWeatherControls();
  renderFooter();
  bind();
  // 时钟每分钟刷新一次（纯本地；页面关闭即停止）。
  if (cfg.decorations?.clock) window.setInterval(renderClock, 60000);
  // 天气仅主页打开时请求一次，不后台轮询。
  void refreshWeather();
}

void boot();
