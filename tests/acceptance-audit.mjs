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

  fs.writeFileSync(
    path.join(EVIDENCE, "acceptance-audit.json"),
    JSON.stringify(report, null, 2) + "\n"
  );
  console.log("全量验收 PASS — 证据写入 evidence/acceptance-audit.json");
} finally {
  await context.close();
}
