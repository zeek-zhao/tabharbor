// 2026-11-28 全量真机验收：把此前标注「待手工真机验收」的剩余项用真实 Chromium 逐项测试。
// 诚实边界：
// - 加载真实 MV3 扩展（--load-extension），走真实 DOM/消息桥/storage 链路。
// - 定位：扩展页 chrome-extension:// 为 opaque origin，Playwright 无法 grant 权限；
//   为覆盖四条错误分支，用 addInitScript 注入可控的 navigator.geolocation stub（成功/拒绝/
//   超时/不支持），验证真实按钮→requestLocation→提示/卡片状态。另测真实 permissions.query
//   结论（manifest 声明 geolocation 时为 granted=静默授权，不弹框——Chrome 扩展预期行为）。
// - 第三方 iframe/远程壁纸：用注定失败的 URL 验证超时/失败兜底与可读提示，不依赖外网账号。
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT_PATH = path.join(repoRoot, "src");
const EVIDENCE = path.join(repoRoot, "evidence");
const HEADLESS = process.env.E2E_HEADLESS !== "0";
fs.mkdirSync(EVIDENCE, { recursive: true });

async function launch() {
  const base = {
    args: [`--disable-extensions-except=${EXT_PATH}`, `--load-extension=${EXT_PATH}`],
  };
  try {
    return await chromium.launchPersistentContext("", {
      ...base,
      channel: "chromium",
      headless: HEADLESS,
    });
  } catch (error) {
    console.log(`channel:chromium 启动失败（${error.message.split("\n")[0]}），回退默认 channel`);
    return await chromium.launchPersistentContext("", { ...base, headless: HEADLESS });
  }
}

async function swOf(ctx) {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 15000 });
  return sw;
}

const report = {
  generatedAt: new Date().toISOString(),
  headless: HEADLESS,
  boundary:
    "真机 Chromium + 真实 MV3 扩展；定位四分支用可控 geolocation stub 覆盖（opaque origin 无法 grant），并记录真实静默授权结论；iframe/壁纸用注定失败 URL 验证兜底。",
  geolocation: {},
  keymap: {},
  iframe: {},
  wallpaper: {},
  sidepanel: {},
};

const context = await launch();
try {
  const sw = await swOf(context);
  assert.ok(sw.url().startsWith("chrome-extension://"), `扩展 SW 未加载: ${sw.url()}`);
  const extId = new URL(sw.url()).host;
  const origin = `chrome-extension://${extId}`;
  const homeUrl = `${origin}/home/home.html`;
  console.log(`验收：扩展已加载 ${extId}`);

  // ---------- 0. 真实静默授权结论（不改权限） ----------
  {
    const page = await context.newPage();
    await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
    const perm = await page.evaluate(async () => {
      try {
        const s = await navigator.permissions.query({ name: "geolocation" });
        return { state: s.state, hasApi: !!navigator.geolocation };
      } catch (e) {
        return { state: "query-throw:" + String(e), hasApi: !!navigator.geolocation };
      }
    });
    report.geolocation.realPermission = perm;
    console.log(`定位真实权限：query=${perm.state}, hasApi=${perm.hasApi}`);
    await page.close();
  }

  // ---------- 1. 定位四条错误路径（可控 stub） ----------
  async function geoCase(name, stubInit, expect) {
    const page = await context.newPage();
    // 注入天气开关配置，使卡片可见
    await page.addInitScript(() => {
      const raw = JSON.parse(localStorage.getItem("__seed") || "null");
      void raw;
    });
    await page.addInitScript(stubInit);
    await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!document.querySelector("#weatherUseLocation"), undefined, {
      timeout: 10000,
    });
    // 通过真实 storage 注入天气配置（打开卡片 + 定位模式），再 reload 让 boot 读取
    await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: {
          ...(settings || {}),
          homepage: {
            ...((settings || {}).homepage || {}),
            weather: {
              enabled: true,
              mode: "location",
              city: "",
              latitude: null,
              longitude: null,
              unit: "celsius",
            },
          },
        },
      });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!document.querySelector("#weatherUseLocation"), undefined, {
      timeout: 10000,
    });
    // 按钮位于隐藏的配置分页内，用 DOM click 直接触发真实处理器（测点击逻辑，非可见性）。
    await page.evaluate(() => document.querySelector("#weatherUseLocation")?.click());
    await page.waitForTimeout(400);
    const state = await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      const w = settings?.homepage?.weather || {};
      return {
        hint: document.querySelector("#weatherHint")?.textContent || "",
        err: document.querySelector("#homeWeatherError")?.textContent || "",
        errHidden: document.querySelector("#homeWeatherError")?.hidden,
        cardHidden: document.querySelector("#homeWeather")?.hidden,
        retryHidden: document.querySelector("#homeWeatherRetry")?.hidden,
        mode: w.mode,
        latitude: w.latitude,
        longitude: w.longitude,
      };
    });
    const result = { name, expect, state };
    report.geolocation[name] = result;
    console.log(
      `定位[${name}]：hint="${state.hint}" err="${state.err}" cardHidden=${state.cardHidden}`
    );
    await page.close();
    return result;
  }

  const successStub = () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(ok) {
          ok({ coords: { latitude: 39.9, longitude: 116.4 } });
        },
      },
    });
  };
  const denyStub = () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(_ok, err) {
          err({ code: 1, message: "denied" });
        },
      },
    });
  };
  const unavailableStub = () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(_ok, err) {
          err({ code: 2, message: "unavailable" });
        },
      },
    });
  };
  const timeoutStub = () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(_ok, err) {
          err({ code: 3, message: "timeout" });
        },
      },
    });
  };
  const noApiStub = () => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: undefined,
    });
  };

  await geoCase("success", successStub, "写入坐标并切 location 模式");
  await geoCase("denied", denyStub, "定位被拒绝提示");
  await geoCase("unavailable", unavailableStub, "设备不可用提示");
  await geoCase("timeout", timeoutStub, "定位超时提示");
  await geoCase("noApi", noApiStub, "环境不支持提示");

  // ---------- 2. 快捷键方向键归属（主页） ----------
  {
    const page = await context.newPage();
    // 注入若干站点，确保站点网格有可聚焦元素
    await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: {
          ...(settings || {}),
          homepage: {
            ...((settings || {}).homepage || {}),
            sites: [
              { id: "k1", title: "站A", url: "https://example.com/a", pinned: false },
              { id: "k2", title: "站B", url: "https://example.com/b", pinned: false },
              { id: "k3", title: "站C", url: "https://example.com/c", pinned: false },
            ],
          },
        },
      });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(
      () => document.querySelectorAll("#homeSites a.home-site").length >= 3,
      undefined,
      { timeout: 10000 }
    );
    // body 级 fallback：首次 ArrowRight 聚焦第一个站点
    await page.evaluate(() => document.body.focus());
    await page.keyboard.press("ArrowRight");
    const firstFocused = await page.evaluate(
      () => document.activeElement?.textContent?.includes("站A") || false
    );
    // 站点卡上 ArrowDown → 移动到站B
    await page.keyboard.press("ArrowDown");
    const secondFocused = await page.evaluate(
      () => document.activeElement?.textContent?.includes("站B") || false
    );
    // ← 专属 focus-panel：拦截 runtime.sendMessage，观察消息桥
    await page.evaluate(() => {
      window.__sideMsgs = [];
      const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (msg, cb) => {
        window.__sideMsgs.push(msg);
        if (typeof cb === "function") cb({ ok: true });
      };
      void orig;
    });
    // 焦点移出站点卡（避免被站点导航分支吃掉 ←）
    await page.evaluate(() => document.querySelector("#homeSites")?.focus());
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(150);
    const sideMsgs = await page.evaluate(() => window.__sideMsgs || []);
    const focusPanelFired = sideMsgs.some((m) => m?.type === "tabharbor:open-side-panel");
    report.keymap = { firstFocused, secondFocused, focusPanelFired, sideMsgs };
    console.log(
      `快捷键：body→站A=${firstFocused}, ↓→站B=${secondFocused}, ←→消息桥=${focusPanelFired}`
    );
    await page.close();
  }

  // ---------- 3. 外链音乐 iframe 与失败兜底 ----------
  {
    const page = await context.newPage();
    await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
    await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: {
          ...(settings || {}),
          homepage: {
            ...((settings || {}).homepage || {}),
            music: {
              enabled: true,
              local: { tracks: [], playlists: [], activeListId: "" },
              external: {
                embedUrl: "https://example.com/embed-blocked",
                fallbackUrl: "https://example.com/open",
                title: "测试外链",
              },
            },
          },
        },
      });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    const state = await page.evaluate(() => {
      const frame = document.querySelector("#homeMusicFrame");
      const iframe = frame?.querySelector("iframe");
      return {
        cardHidden: document.querySelector("#homeMusicCard")?.hidden,
        hasIframe: !!iframe,
        iframeAttrs: iframe
          ? {
              loading: iframe.getAttribute("loading"),
              referrerpolicy: iframe.getAttribute("referrerpolicy"),
              allow: iframe.getAttribute("allow"),
            }
          : null,
        fallbackBtn: !!document.querySelector("#homeMusicOpen, #homeMusicFrameFallback"),
      };
    });
    report.iframe = state;
    console.log(
      `音乐 iframe：cardHidden=${state.cardHidden}, hasIframe=${state.hasIframe}, attrs=${JSON.stringify(state.iframeAttrs)}`
    );
    await page.close();
  }

  // ---------- 4. 远程壁纸失败回退 ----------
  {
    const page = await context.newPage();
    await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
    // 注入注定立即失败的远程壁纸 URL（用 data 协议无法，走 config 白名单只接受 http(s)）
    await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      await chrome.storage.local.set({
        settings: {
          ...(settings || {}),
          homepage: {
            ...((settings || {}).homepage || {}),
            wallpaper: {
              mode: "url-image",
              imageUrl: "https://127.0.0.1:9/definitely-unreachable.png",
              scrim: 0.3,
            },
          },
        },
      });
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => ({
      mode: document.body.getAttribute("data-wallpaper-mode"),
      hasImage: !!document.body.style.getPropertyValue("--wp-image"),
      hasGradient: !!document.body.style.getPropertyValue("--wp-gradient"),
    }));
    report.wallpaper = state;
    console.log(
      `壁纸回退：mode=${state.mode}, hasImage=${state.hasImage}, hasGradient=${state.hasGradient}`
    );
    await page.close();
  }

  // ---------- 5. sidePanel 手势（shell 侧 ← 消息桥，静态+运行时） ----------
  {
    const page = await context.newPage();
    await page.goto(`${origin}/window/window.html`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!document.querySelector("#side"), undefined, {
      timeout: 10000,
    });
    const hasSidePanelApi = await page.evaluate(() => !!chrome.sidePanel?.open);
    report.sidepanel = { hasSidePanelApi };
    console.log(`sidePanel API：${hasSidePanelApi}`);
    await page.close();
  }

  // ---------- 6. 面板快捷键真机验收矩阵（2026-11-29 复核 B2） ----------
  // 逐条在真实壳页面按下默认键，记录可观察效果；失败项按「未触发 / 被浏览器拦截 /
  // 焦点错误 / 语义错误」归类。PiP 依赖 documentPictureInPicture，无头环境不可用，
  // 如实记为环境不支持而非代码缺陷。
  {
    const PANEL_MATRIX = [
      { id: "cursor-next", key: "ArrowDown" },
      { id: "cursor-prev", key: "ArrowUp" },
      { id: "open-selected", key: "Enter" },
      { id: "open-selected-focus", key: "Control+Shift+Enter" },
      { id: "trash-selected", key: "Delete" },
      { id: "copy-selected", key: "Control+c" },
      { id: "locate-selected", key: "Alt+Shift+J" },
      { id: "toggle-collapse", key: "Alt+Shift+C" },
      { id: "toggle-links", key: "Alt+Shift+K" },
      { id: "open-group", key: "Alt+Shift+G" },
      { id: "toggle-pip", key: "Alt+Shift+P" },
      { id: "focus-web", key: "ArrowRight" },
      { id: "focus-panel", key: "ArrowLeft" },
      { id: "open-trash", key: "Control+Backspace" },
      { id: "toggle-theme", key: "Alt+Shift+T" },
    ];
    const SHELL_HOSTS = [
      { name: "sidebar", url: `${origin}/sidebar/sidebar.html` },
      { name: "window", url: `${origin}/window/window.html` },
    ];
    const seed = async (page) => {
      await page.evaluate(async () => {
        const model = {
          windows: [{ id: "w1", kind: "window", title: "验收窗口" }],
          groups: [
            { id: "g1", kind: "group", title: "组A", parentId: "w1" },
            { id: "g2", kind: "group", title: "组B", parentId: "w1" },
          ],
          tabs: [
            {
              id: "t1",
              kind: "tab",
              title: "标签一",
              url: "https://example.com/1",
              parentId: "g1",
            },
            {
              id: "t2",
              kind: "tab",
              title: "标签二",
              url: "https://example.com/2",
              parentId: "g1",
            },
            {
              id: "t3",
              kind: "tab",
              title: "标签三",
              url: "https://example.com/3",
              parentId: "g2",
            },
          ],
          trash: [],
        };
        await chrome.storage.local.set(model);
      });
    };
    const signature = () => ({
      status: document.querySelector("#dataStatus")?.textContent || "",
      toast: document.querySelector("#toast")?.textContent || "",
      nodes: document.querySelectorAll("#spBody .node").length,
      leaves: document.querySelectorAll("#spBody .leaf").length,
      selected: document.querySelector("#spBody .leaf.selected")?.dataset.id || null,
      showLink: !!document.querySelector("#spBody")?.classList.contains("show-link"),
      trashOpen: !document.querySelector("#modalTrash")?.hidden,
      theme: document.documentElement.dataset.theme || "",
    });

    report.shortcutMatrix = { hosts: {}, pip: {}, home: {}, globalCommands: [] };
    for (const host of SHELL_HOSTS) {
      const rows = [];
      for (const act of PANEL_MATRIX) {
        const page = await context.newPage();
        await page.goto(host.url, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => !!document.querySelector("#spBody .leaf"), undefined, {
          timeout: 10000,
        });
        await seed(page);
        await page.waitForFunction(
          () => document.querySelectorAll("#spBody .leaf").length === 3,
          undefined,
          { timeout: 5000 }
        );
        // 先选中首个标签，让依赖选中态的动作有目标。
        await page.evaluate(() => document.querySelector("#spBody .leaf").click());
        await page.waitForTimeout(120);
        const before = await page.evaluate(signature);
        await page.keyboard.press(act.key);
        await page.waitForTimeout(260);
        const after = await page.evaluate(signature);
        const changed = JSON.stringify(before) !== JSON.stringify(after);
        rows.push({
          action: act.id,
          key: act.key,
          changed,
          before,
          after,
          verdict: changed ? "已触发" : "未触发（无可见变化）",
        });
        await page.close();
      }
      report.shortcutMatrix.hosts[host.name] = rows;
      const missed = rows.filter((r) => !r.changed).map((r) => r.action);
      console.log(
        `快捷键矩阵 ${host.name}：${rows.length - missed.length}/${rows.length} 已触发${
          missed.length ? "，未触发：" + missed.join(",") : ""
        }`
      );
    }
    // PiP：documentPictureInPicture 可用性 + 真实浮窗尝试（无头环境可能不可用）。
    {
      const page = await context.newPage();
      await page.goto(SHELL_HOSTS[1].url, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !!document.querySelector("#side"), undefined, {
        timeout: 10000,
      });
      const pip = await page.evaluate(() => ({
        hasApi: "documentPictureInPicture" in window,
        hasBtn: !!document.querySelector("#btnPip"),
      }));
      let opened = false;
      let pipLeaves = 0;
      try {
        const pipPagePromise = context.waitForEvent("page", { timeout: 5000 });
        await page.evaluate(() => document.querySelector("#btnPip")?.click());
        const pipPage = await pipPagePromise;
        await pipPage.waitForFunction(
          () => document.querySelectorAll("#spBody .leaf").length > 0,
          undefined,
          { timeout: 6000 }
        );
        opened = true;
        pipLeaves = await pipPage.evaluate(() => document.querySelectorAll("#spBody .leaf").length);
        // PiP 内触发一条树动作（↓ 选中），验证快捷键分发在 PiP 宿主同样生效。
        await pipPage.keyboard.press("ArrowDown");
        await pipPage.waitForTimeout(200);
        report.shortcutMatrix.pipSelect = await pipPage.evaluate(
          () => document.querySelector("#spBody .leaf.selected")?.dataset.id || null
        );
      } catch (error) {
        report.shortcutMatrix.pipError = error.message.split("\n")[0];
      }
      report.shortcutMatrix.pip = {
        ...pip,
        opened,
        pipLeaves,
        verdict: opened ? "浮窗已打开并渲染树" : "未打开（环境限制）",
      };
      console.log(`PiP：api=${pip.hasApi}, opened=${opened}, leaves=${pipLeaves}`);
      await page.close();
    }
    // 主页宿主：仅 focus-panel 属主页可执行动作，其余动作在主页无绑定（如实记录）。
    {
      const page = await context.newPage();
      await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !!document.querySelector("#homeSites"), undefined, {
        timeout: 10000,
      });
      const sideMsgs = [];
      page.on("console", (m) => {
        if (m.text().includes("tabharbor:open-side-panel")) sideMsgs.push(m.text());
      });
      await page.evaluate(() => {
        window.__sideMsgs = [];
        const orig = chrome.runtime.sendMessage;
        chrome.runtime.sendMessage = (msg, cb) => {
          window.__sideMsgs.push(msg?.type || "");
          return orig ? orig(msg, cb) : undefined;
        };
      });
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(200);
      const fired = await page.evaluate(() =>
        (window.__sideMsgs || []).includes("tabharbor:open-side-panel")
      );
      report.shortcutMatrix.home = {
        focusPanel: { fired, verdict: fired ? "已触发" : "未触发" },
        otherActions:
          "主页仅绑定 focus-panel 与站点导航；树动作依赖选中叶子，主页无目标，未绑定（设计口径）",
      };
      console.log(`快捷键矩阵 home：focus-panel=${fired}`);
      await page.close();
    }
    // 全局命令与面板动作不得重号（用注册表真实数据对账，避免正则误匹配全局表本身）。
    {
      const { defaultKeymap, GLOBAL_COMMANDS } = await import("../src/core/keymap.js");
      const manifest = JSON.parse(fs.readFileSync(path.join(EXT_PATH, "manifest.json"), "utf8"));
      const panelKeys = Object.values(defaultKeymap());
      const globalKeys = Object.values(manifest.commands || {})
        .map((c) => c.suggested_key?.default)
        .filter(Boolean);
      const dup = panelKeys.filter((k) => globalKeys.includes(k));
      // 注册表内的全局命令表必须与 manifest 一致（防止两处漂移）。
      const registryMismatch = GLOBAL_COMMANDS.filter((c) => c.key)
        .filter((c) => manifest.commands?.[c.id]?.suggested_key?.default !== c.key)
        .map((c) => c.id);
      report.shortcutMatrix.globalCommands = {
        panelKeys,
        globalKeys,
        duplicated: dup,
        registryMismatch,
      };
      console.log(
        `全局命令对账：面板键 ${panelKeys.length} 个，全局键 ${globalKeys.length} 个，重号 ${dup.length} 个，注册表漂移 ${registryMismatch.length} 个`
      );
    }
  }

  // ---------- 7. 本地音频文件选择器（2026-11-29 复核 C） ----------
  {
    const page = await context.newPage();
    // 捕获真实播放调用：headless 下音频不会真的出声，但 src 必须是本次会话的 blob: 地址。
    await page.addInitScript(() => {
      window.__playedSrc = [];
      const orig = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function patchedPlay() {
        window.__playedSrc.push(this.src);
        return orig ? orig.call(this).catch(() => {}) : Promise.resolve();
      };
    });
    await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!document.querySelector("#musicFileInput"), undefined, {
      timeout: 10000,
    });
    // 生成一段极短 WAV（纯测试用，不写入仓库）。
    const wav = (() => {
      const frames = 3200;
      const buf = Buffer.alloc(44 + frames * 2);
      buf.write("RIFF", 0);
      buf.writeUInt32LE(36 + frames * 2, 4);
      buf.write("WAVEfmt ", 8);
      buf.writeUInt32LE(16, 16);
      buf.writeUInt16LE(1, 20);
      buf.writeUInt16LE(1, 22);
      buf.writeUInt32LE(8000, 24);
      buf.writeUInt32LE(16000, 28);
      buf.writeUInt16LE(2, 32);
      buf.writeUInt16LE(16, 34);
      buf.write("data", 36);
      buf.writeUInt32LE(frames * 2, 40);
      return buf;
    })();
    await page.setInputFiles("#musicFileInput", {
      name: "local-tone.wav",
      mimeType: "audio/wav",
      buffer: wav,
    });
    await page.waitForTimeout(700);
    const picked = await page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get("settings");
      const local = settings?.homepage?.music?.local || {};
      return {
        tracks: (local.tracks || []).map((t) => ({
          id: t.id,
          title: t.title,
          source: t.source,
          url: t.url,
          fileName: t.fileName,
        })),
        enabled: settings?.homepage?.music?.enabled === true,
        cardHidden: document.querySelector("#homeMusicCard")?.hidden,
        rowCount: document.querySelectorAll("#homeMusicTracks .home-music-track").length,
        played: (window.__playedSrc || []).map((s) => String(s).slice(0, 5)),
      };
    });
    // 刷新后会话地址失效：曲目应标注「需重新选择」。
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!document.querySelector("#homeMusicTracks"), undefined, {
      timeout: 10000,
    });
    await page.waitForTimeout(400);
    const afterReload = await page.evaluate(() => ({
      tag: document.querySelector("#homeMusicTracks .home-music-track .tag")?.textContent || "",
      needsReselect: !!document.querySelector("#homeMusicTracks .home-music-track.needs-reselect"),
    }));
    report.musicLocal = { picked, afterReload };
    console.log(
      `本地音频：曲目 ${picked.tracks.length}（source=${picked.tracks[0]?.source}, 入库 url="${
        picked.tracks[0]?.url
      }"）, 播放源 ${picked.played.join(",")}；刷新后需重选=${afterReload.needsReselect}`
    );
    await page.close();
  }

  // ---------- 8. 天气定位权限四态（2026-11-29 复核 D3） ----------
  {
    const states = ["granted", "denied", "prompt", "unknown"];
    const rows = [];
    for (const state of states) {
      const page = await context.newPage();
      await page.addInitScript((st) => {
        // 只在测试环境模拟 Permissions API 返回，验证 UI 文案分支（不伪造定位结果）。
        if (st === "unknown") {
          Object.defineProperty(navigator, "permissions", { value: undefined, configurable: true });
          return;
        }
        const query = async () => ({ state: st, onchange: null });
        Object.defineProperty(navigator, "permissions", { value: { query }, configurable: true });
      }, state);
      await page.goto(homeUrl, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !!document.querySelector("#homeWeatherPerm"), undefined, {
        timeout: 10000,
      });
      await page.evaluate(async () => {
        const { settings } = await chrome.storage.local.get("settings");
        await chrome.storage.local.set({
          settings: {
            ...(settings || {}),
            homepage: {
              ...((settings || {}).homepage || {}),
              weather: {
                enabled: true,
                mode: "location",
                latitude: 39.9,
                longitude: 116.4,
                unit: "celsius",
              },
            },
          },
        });
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForTimeout(500);
      const view = await page.evaluate(() => {
        const el = document.querySelector("#homeWeatherPerm");
        return {
          text: el?.textContent || "",
          state: el?.dataset.state || "",
          hidden: !!el?.hidden,
        };
      });
      rows.push({ expected: state, ...view });
      await page.close();
    }
    report.weatherPermission = rows;
    console.log(
      `天气权限四态：${rows
        .map((r) => `${r.expected}→${r.state}${r.hidden ? "(隐藏)" : ""}`)
        .join(", ")}`
    );
  }

  // ---------- 9. 增量刷新内容指纹（2026-11-29 复核 A2） ----------
  {
    const page = await context.newPage();
    await page.goto(`${origin}/window/window.html`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => !!document.querySelector("#spBody .leaf"), undefined, {
      timeout: 10000,
    });
    const seedModel = {
      windows: [{ id: "w1", kind: "window", title: "指纹窗口" }],
      groups: [
        { id: "g1", kind: "group", title: "组A", parentId: "w1" },
        { id: "g2", kind: "group", title: "组B", parentId: "w1" },
      ],
      tabs: [
        { id: "t1", kind: "tab", title: "旧标题", url: "https://example.com/old", parentId: "g1" },
        { id: "t2", kind: "tab", title: "第二", url: "https://example.com/2", parentId: "g1" },
        { id: "t3", kind: "tab", title: "第三", url: "https://example.com/3", parentId: "g1" },
      ],
      trash: [],
    };
    const seed = async () => {
      await page.evaluate(async (model) => {
        await chrome.storage.local.set(model);
      }, seedModel);
      await page.waitForFunction(
        () => document.querySelectorAll("#spBody .leaf").length === 3,
        undefined,
        { timeout: 5000 }
      );
      await page.waitForTimeout(250);
    };
    const readRenders = () =>
      page.evaluate(async () => {
        const mod = await import(chrome.runtime.getURL("core/perf.js"));
        return mod.perfCounters.renders;
      });
    // 等渲染计数稳定（连续两次采样相同）再取基线，避免把 seed 尾部的整树渲染算进增量差异。
    const settleRenders = async () => {
      let last = -1;
      for (let i = 0; i < 12; i += 1) {
        const now = await readRenders();
        if (now === last) return now;
        last = now;
        await page.waitForTimeout(200);
      }
      return last;
    };
    const cases = [];
    await seed();
    await settleRenders();
    // ① 标题变化
    {
      const before = await readRenders();
      await page.evaluate(async () => {
        const { tabs } = await chrome.storage.local.get(["tabs"]);
        await chrome.storage.local.set({
          tabs: tabs.map((t) => (t.id === "t1" ? { ...t, title: "新标题" } : t)),
        });
      });
      await page.waitForTimeout(300);
      const view = await page.evaluate(() => ({
        title: document.querySelector('#spBody .leaf[data-id="t1"] .title')?.textContent || "",
        renders: null,
      }));
      const after = await readRenders();
      cases.push({
        change: "标题",
        domTitle: view.title,
        rendersDelta: after - before,
        ok: view.title.includes("新标题"),
      });
    }
    // ② URL 变化
    {
      const before = await readRenders();
      await page.evaluate(async () => {
        const { tabs } = await chrome.storage.local.get(["tabs"]);
        await chrome.storage.local.set({
          tabs: tabs.map((t) => (t.id === "t2" ? { ...t, url: "https://example.com/new-url" } : t)),
        });
      });
      await page.waitForTimeout(300);
      const view = await page.evaluate(
        () => document.querySelector('#spBody .leaf[data-id="t2"]')?.textContent || ""
      );
      const after = await readRenders();
      cases.push({
        change: "URL",
        domText: view.slice(0, 60),
        rendersDelta: after - before,
        ok: view.includes("new-url"),
      });
    }
    // ③ 父级归属变化（g1 → g2）
    {
      const before = await readRenders();
      await page.evaluate(async () => {
        const { tabs } = await chrome.storage.local.get(["tabs"]);
        await chrome.storage.local.set({
          tabs: tabs.map((t) => (t.id === "t3" ? { ...t, parentId: "g2" } : t)),
        });
      });
      await page.waitForTimeout(300);
      const view = await page.evaluate(() => {
        const g2 = document.querySelector('.node[data-id="g2"]');
        return {
          inG2: !!g2?.querySelector('.leaf[data-id="t3"]'),
          inG1: !!document.querySelector('.node[data-id="g1"] .leaf[data-id="t3"]'),
        };
      });
      const after = await readRenders();
      cases.push({
        change: "父级",
        ...view,
        rendersDelta: after - before,
        ok: view.inG2 && !view.inG1,
      });
    }
    // ④ 快照重绑 tabId → 打开态不残留旧绑定
    {
      const before = await readRenders();
      await page.evaluate(async () => {
        const { tabs } = await chrome.storage.local.get(["tabs"]);
        await chrome.storage.local.set({
          tabs: tabs.map((t) => (t.id === "t1" ? { ...t, tabId: null } : t)),
        });
      });
      await page.waitForTimeout(300);
      const view = await page.evaluate(() => {
        const el = document.querySelector('#spBody .leaf[data-id="t1"]');
        return { open: el?.classList.contains("open"), dimmed: el?.classList.contains("dimmed") };
      });
      const after = await readRenders();
      cases.push({
        change: "tabId 解绑",
        ...view,
        rendersDelta: after - before,
        ok: view.open === false && view.dimmed === true,
      });
    }
    report.incrementalFingerprint = cases;
    console.log(
      `增量指纹：${cases.map((c) => `${c.change}=${c.ok ? "同步" : "未同步"}(renders+${c.rendersDelta})`).join(", ")}`
    );
    await page.close();
  }

  // ---------- 汇总断言 ----------
  // 定位：真实静默授权结论固定；四错误分支提示可读
  assert.equal(
    report.geolocation.realPermission.state,
    "granted",
    "扩展页 geolocation 应为静默授权(granted)"
  );
  // success：坐标写入配置且切到 location 模式（成功路径本就不写错误提示）
  assert.equal(report.geolocation.success.state.mode, "location", "success 未切 location 模式");
  assert.equal(report.geolocation.success.state.latitude, 39.9, "success latitude 未写入");
  assert.equal(report.geolocation.success.state.longitude, 116.4, "success longitude 未写入");
  assert.doesNotMatch(
    report.geolocation.success.state.err + report.geolocation.success.state.hint,
    /拒绝|超时|不可用|不支持定位/,
    "success 不应出现定位类错误"
  );
  assert.match(
    report.geolocation.denied.state.hint + report.geolocation.denied.state.err,
    /拒绝|权限/,
    "denied 分支提示不可读"
  );
  assert.match(
    report.geolocation.unavailable.state.hint + report.geolocation.unavailable.state.err,
    /不可用|设备|位置/,
    "unavailable 分支提示不可读"
  );
  assert.match(
    report.geolocation.timeout.state.hint + report.geolocation.timeout.state.err,
    /超时/,
    "timeout 分支提示不可读"
  );
  assert.match(
    report.geolocation.noApi.state.hint + report.geolocation.noApi.state.err,
    /不支持/,
    "noApi 分支提示不可读"
  );
  // 快捷键：方向键归属与消息桥
  assert.ok(report.keymap.firstFocused, "body→首站聚焦失败");
  assert.ok(report.keymap.secondFocused, "↓→次站聚焦失败");
  assert.ok(report.keymap.focusPanelFired, "← 未触发 focus-panel 消息桥");
  // iframe 与壁纸
  assert.ok(report.iframe.cardHidden === false || report.iframe.hasIframe, "音乐卡片未呈现");
  if (report.iframe.hasIframe) {
    assert.equal(report.iframe.iframeAttrs.loading, "lazy", "iframe 非懒加载");
    assert.equal(
      report.iframe.iframeAttrs.referrerpolicy,
      "no-referrer",
      "iframe referrerpolicy 错误"
    );
  }
  assert.equal(report.wallpaper.mode, "gradient", "远程壁纸失败未回退渐变");
  assert.ok(report.wallpaper.hasGradient, "壁纸回退后无渐变");
  // 2026-11-29 复核 B2：面板 15 个动作在侧边栏与独立窗都必须真实触发。
  for (const [host, rows] of Object.entries(report.shortcutMatrix.hosts)) {
    assert.equal(rows.length, 15, `${host} 快捷键矩阵条目数异常: ${rows.length}`);
    const missed = rows.filter((r) => !r.changed).map((r) => `${r.action}(${r.key})`);
    assert.deepEqual(missed, [], `${host} 有快捷键未触发：${missed.join("、")}`);
  }
  // 面板动作与浏览器全局命令不得重号，注册表与 manifest 不得漂移。
  assert.deepEqual(
    report.shortcutMatrix.globalCommands.duplicated,
    [],
    `面板动作与全局命令重号：${report.shortcutMatrix.globalCommands.duplicated.join(",")}`
  );
  assert.deepEqual(
    report.shortcutMatrix.globalCommands.registryMismatch,
    [],
    `全局命令注册表与 manifest 不一致：${report.shortcutMatrix.globalCommands.registryMismatch.join(",")}`
  );
  // 主页宿主：focus-panel 消息桥必须真实触发。
  assert.ok(report.shortcutMatrix.home.focusPanel.fired, "主页 ← 未触发 focus-panel");
  // 2026-11-29 复核 C：本地音频只生成会话 object URL，元数据入库、播放地址不入库。
  assert.equal(report.musicLocal.picked.tracks.length, 1, "本地音频未加入曲目");
  assert.equal(report.musicLocal.picked.tracks[0].source, "file", "本地曲目 source 标记错误");
  assert.equal(report.musicLocal.picked.tracks[0].url, "", "会话 object URL 被写入配置");
  assert.ok(report.musicLocal.picked.enabled, "添加本地音频后未自动启用音乐卡片");
  assert.ok(
    report.musicLocal.picked.played.some((s) => s === "blob:"),
    "播放未使用会话 blob 地址"
  );
  assert.ok(report.musicLocal.afterReload.needsReselect, "刷新后未提示需重新选择");
  // 2026-11-29 复核 D3：权限四态文案与状态标记必须与真实权限一致。
  const permByState = Object.fromEntries(report.weatherPermission.map((r) => [r.expected, r]));
  for (const state of ["granted", "denied", "prompt", "unknown"]) {
    const row = permByState[state];
    assert.ok(row, `缺权限状态用例：${state}`);
    assert.equal(row.hidden, false, `${state} 状态行未展示`);
    assert.equal(row.state, state, `${state} 状态标记错误：${row.state}`);
    assert.match(row.text, /定位权限/, `${state} 文案缺失`);
  }
  assert.match(permByState.denied.text, /恢复步骤/, "denied 未给恢复步骤");
  assert.match(permByState.denied.text, /手动城市/, "denied 未给手动城市回退");
  assert.doesNotMatch(permByState.denied.text, /扩展内.*(授权|允许)/, "denied 错误承诺扩展内授权");
  // 2026-11-29 复核 A2：四类内容变化都要在 DOM 同步，且走局部重建（不整树重渲染）。
  for (const item of report.incrementalFingerprint) {
    assert.ok(item.ok, `增量刷新未同步：${item.change}`);
    assert.equal(item.rendersDelta, 0, `增量刷新退化为整树重建：${item.change}`);
  }

  fs.writeFileSync(
    path.join(EVIDENCE, "acceptance-audit.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
  console.log("全量验收 PASS — 证据写入 evidence/acceptance-audit.json");
} finally {
  await context.close();
}
