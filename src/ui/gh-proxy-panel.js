// GitHub 加速面板（v0.6.0 §4.2 从 shell.js 抽出）。
// 职责：把 gh 加速配置画到 DOM、把用户操作落库、调 DNR 封装应用/清理规则。
// 状态判定、规则构造、配置归一化等纯函数仍在 core/gh-proxy.js（BDD 直测），本模块只做 UI 绑定。
//
// 依赖全部由 ctx 注入（getSettings / chrome / toast / saveSettingsPatch / mainHost），
// 不引用 shell 闭包变量，便于独立测试与复用；shell 只持有 createGhProxyPanel(ctx) 返回的实例。
import * as ghProxy from "../core/gh-proxy.js";
import * as ghProxyDnr from "../core/gh-proxy-dnr.js";

export function createGhProxyPanel(ctx) {
  const { getSettings, chrome, toast, saveSettingsPatch, mainHost } = ctx;

  const ghProxyCfg = () => ghProxy.toStoredGhProxy(getSettings()?.ghProxy);
  const ghProxyExtensionId = () => {
    try {
      return (chrome && chrome.runtime && chrome.runtime.id) || "";
    } catch {
      return "";
    }
  };

  const renderGhProxyBadge = (host, state, cfg = null) => {
    const r = host.root;
    const badge = r.querySelector("#ghProxyBadge");
    if (!badge) return;
    badge.textContent = state.text;
    badge.classList.toggle("on", state.state === "active");
    badge.classList.toggle(
      "warn",
      state.state === "invalid" || state.state === "error" || state.state === "unauthorized"
    );
    // 2026-12-04 复核新增：页面加速角标——pageProxy 与 gh 通道同时开启且规则确实生效时提醒地址栏代价
    const pageWarn = r.querySelector("#ghProxyPageWarn");
    if (pageWarn)
      pageWarn.hidden = !(
        state.state === "active" &&
        cfg &&
        cfg.pageProxy === true &&
        cfg.channels &&
        cfg.channels.gh !== false
      );
    const err = r.querySelector("#ghProxyError");
    if (err) {
      const text =
        state.state === "invalid" || state.state === "error" || state.state === "unauthorized"
          ? state.text
          : "";
      err.textContent = text;
      err.hidden = !text;
    }
  };

  // 异步补「权限是否已授予」与「实际写入几条规则」，避免徽标只看配置不看真实状态。
  const refreshGhProxyState = async (host = mainHost) => {
    const cfg = ghProxyCfg();
    if (!cfg.enabled) {
      renderGhProxyBadge(host, ghProxy.proxyStateOf(cfg, true), cfg);
      return;
    }
    const granted = await ghProxyDnr.hasProxyHosts(cfg, chrome);
    const applied = (await ghProxyDnr.readAppliedRules(chrome)).length;
    renderGhProxyBadge(host, ghProxy.proxyStateOf(cfg, granted, { applied }), cfg);
  };

  const syncGhProxyFields = (host = mainHost) => {
    const r = host.root;
    const cfg = ghProxyCfg();
    const sw = r.querySelector("#ghProxyEnabled");
    if (sw) sw.classList.toggle("on", cfg.enabled);
    const sub = r.querySelector("#ghProxySub");
    if (sub) sub.classList.toggle("hidden", !cfg.enabled);
    const hostInput = r.querySelector("#ghProxyHost");
    if (hostInput && host.doc.activeElement !== hostInput) hostInput.value = cfg.host;
    const keyInput = r.querySelector("#ghProxyKey");
    if (keyInput && host.doc.activeElement !== keyInput) keyInput.value = cfg.key;
    r.querySelectorAll("[data-ghproxy-mode]").forEach((row) =>
      row.classList.toggle("selected", row.dataset.ghproxyMode === cfg.mode)
    );
    r.querySelectorAll("[data-ghproxy-ch]").forEach((btn) => {
      // 2026-12-05 复核（P2-1）：pageProxy 关闭时 gh 通道强制渲染 off——
      // 老配置是 channels.gh=true，之前「亮着却被 dim 拦住」，用户点了被 toast 拦。
      const isGh = btn.dataset.ghproxyCh === "gh";
      const on = cfg.channels[btn.dataset.ghproxyCh] !== false && (!isGh || cfg.pageProxy === true);
      btn.classList.toggle("on", on);
    });
    const pb = r.querySelector("#ghProxyPassBackup");
    if (pb) pb.classList.toggle("on", cfg.passBackup === true);
    // 2026-12-04 复核新增：页面加速开关态；gh 通道在页面加速关闭时灰显（不可点）。
    const pageSw = r.querySelector("#ghProxyPage");
    if (pageSw) pageSw.classList.toggle("on", cfg.pageProxy === true);
    r.querySelectorAll('[data-ghproxy-ch-row="gh"]').forEach((row) =>
      row.classList.toggle("dim", cfg.pageProxy !== true)
    );
    // 认证页只在 Cookie 模式有意义（路径模式地址自带 KEY）。
    const authBtn = r.querySelector("#ghProxyAuth");
    if (authBtn) authBtn.disabled = cfg.mode !== "cookie";
    // 2026-12-04 复核修复（P1-2）：初次渲染不假设已授权（granted 传 null），
    // 由异步 refreshGhProxyState 用真实权限/规则数覆盖，避免开关瞬间闪「已生效 N 条」。
    renderGhProxyBadge(host, ghProxy.proxyStateOf(cfg, null), cfg);
    void refreshGhProxyState(host);
  };

  // 从 DOM 读回当前配置（含未保存的输入），交给纯函数归一化后落库。
  const readGhProxyUi = (host) => {
    const r = host.root;
    const base = ghProxyCfg();
    const domChannels = {};
    r.querySelectorAll("[data-ghproxy-ch]").forEach((btn) => {
      domChannels[btn.dataset.ghproxyCh] = btn.classList.contains("on");
    });
    // 2026-12-05 v0.5.1（P3）：pageProxy 关闭时 gh 通道被 P2-1 灰显渲染为 off，
    // 那是「闸门关闭」而非用户主动关闭；沿用存储偏好，避免改 api 等其它设置时把
    // channels.gh=true 悄悄覆盖成 false。
    const channels = ghProxy.mergeChannelPreferences(
      base.channels,
      domChannels,
      base.pageProxy === true ? [] : ["gh"]
    );
    const modeRow = [...r.querySelectorAll("[data-ghproxy-mode]")].find((row) =>
      row.classList.contains("selected")
    );
    return ghProxy.toStoredGhProxy({
      ...base,
      host: r.querySelector("#ghProxyHost") ? r.querySelector("#ghProxyHost").value : base.host,
      key: r.querySelector("#ghProxyKey") ? r.querySelector("#ghProxyKey").value : base.key,
      mode: modeRow ? modeRow.dataset.ghproxyMode : base.mode,
      channels,
      pageProxy: !!(
        r.querySelector("#ghProxyPage") && r.querySelector("#ghProxyPage").classList.contains("on")
      ),
      passBackup: !!(
        r.querySelector("#ghProxyPassBackup") &&
        r.querySelector("#ghProxyPassBackup").classList.contains("on")
      ),
    });
  };

  /**
   * 应用一份配置：需要时先申请 host 权限 → 落库 → 让 SW 统一写 DNR 规则 → 按回传结果提示。
   * 2026-12-05 复核（P1-1 单一写者）：UI 不再直接写规则——之前 UI 写规则 + SW storage.onChanged
   * 又写一次，快速连点会出现「storage=新配置、规则=旧配置」且 signature 锁死不自愈。
   * 现在 UI 只落库，规则由 SW 经 ghProxy:sync 消息统一写；sendMessage 的 Promise 等到 SW 返回，
   * toast 时序不变。仅当消息通道不可用（测试/无 SW）时降级为本地直写。
   * 2026-12-05 v0.5.1 复核（P1 回归修复）：**落库必须先行**——SW 的 ghProxy:sync 走 loadAll 从
   * storage 读配置，若先 sync 后落库，SW 读到旧配置 → 开启误报「配置不完整」/关闭误报「已生效」。
   * 现顺序：静默落库新配置 → SW 以新配置同步 → 用 ghApplyOutcome(新配置, 回传) 生成文案。
   * 用户拒绝授权时不写规则，配置照常保存，状态显示「未授权」，不影响其它功能。
   */
  const syncRulesViaSw = async (cfg) => {
    const extId = ghProxyExtensionId();
    // 有 runtime.sendMessage 才走消息通道（真机单一写者）。
    if (chrome && chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
      try {
        const res = await chrome.runtime.sendMessage({ type: "ghProxy:sync" });
        if (res && typeof res === "object" && typeof res.ok === "boolean") {
          return { ok: res.ok, applied: res.applied || 0, error: res.error || null };
        }
      } catch {
        /* 无监听端/通道错误 → 降级本地直写 */
      }
    }
    // 降级：测试环境或 SW 未就绪，UI 本地直写（避免功能完全不可用）。
    return ghProxyDnr.syncProxyRules(cfg, chrome, { extensionId: extId });
  };

  const applyGhProxyConfigInner = async (
    host = mainHost,
    next = null,
    { requestPermission = false } = {}
  ) => {
    // 2026-12-04 复核修复（P0-1）：next / readGhProxyUi 都是 toStoredGhProxy 投影
    // （不含 hostValid/hostError 派生字段），判定前必须再归一化取回派生值——
    // 否则 hostValid 恒为 undefined，启用永远误报「代理地址非法：undefined」且规则写不进去。
    const stored = next ? ghProxy.toStoredGhProxy(next) : readGhProxyUi(host);
    // 2026-12-05 复核（P1-3）：页面加速联动走纯函数 ghProxy.linkPageProxyChannels——
    // pageProxy 置 true 且 gh 通道关闭时一并打开；置 false 时保持用户偏好。
    const linked = ghProxy.linkPageProxyChannels(stored);
    const view = ghProxy.normalizeGhProxyConfig(linked);
    if (view.enabled && !view.hostValid) {
      toast("代理地址非法：" + view.hostError);
      syncGhProxyFields(host);
      return null;
    }
    if (view.enabled && requestPermission) {
      const req = await ghProxyDnr.requestProxyHosts(linked, chrome);
      if (!req.granted) {
        const saved = await saveSettingsPatch(
          { ghProxy: { ...linked, lastError: "" } },
          "已保存配置，但未授予主机权限：加速未生效"
        );
        syncGhProxyFields(host);
        return saved;
      }
    }
    // 【v0.5.1 P1 回归修复】统一走可注入协调器：静默落库新配置 → SW 以新配置同步 →
    // 用新配置+回传生成文案 → 回写并提示。修复 v0.5.0「先同步后落库」SW 读旧配置、
    // toast 与徽标自相矛盾的回归。BDD 可注入 spy 对同一函数做行为断言。
    const cfg = { ...linked, lastError: "" };
    const { saved } = await ghProxy.runGhProxyApply(cfg, {
      save: (c, text) => saveSettingsPatch({ ghProxy: c }, text),
      sync: (c) => syncRulesViaSw(c),
    });
    // P1-3 联动提示：页面加速自动打开了 gh 通道时明确告知。
    if (view.pageProxy === true && next && next.channels && next.channels.gh === false) {
      toast("已同时开启 github 网页通道：地址栏将显示为代理域名");
    }
    syncGhProxyFields(host);
    return saved;
  };

  // 2026-12-05 v0.5.1（P1 单一写者）：apply 串行队列。
  // 落库先行后，快速连点会让多个「落库→SW 同步→回写」交错，signature 与规则乱序，
  // 出现「storage=4 条、规则=0 条」。串行化后每组原子完成，最后一次点击（读最新 DOM）
  // 一定收敛到正确配置与规则，从 UI 侧彻底消除竞态。
  let ghApplyTail = Promise.resolve();
  const applyGhProxyConfig = (host = mainHost, next = null, opts = {}) => {
    const run = ghApplyTail.then(() => applyGhProxyConfigInner(host, next, opts));
    ghApplyTail = run.catch(() => {});
    return run;
  };

  const bindGhProxyControls = (host) => {
    const r = host.root;
    const apply = (patch = {}, opts = {}) =>
      applyGhProxyConfig(host, { ...readGhProxyUi(host), ...patch }, opts);
    r.querySelector("#ghProxyEnabled")?.addEventListener("click", (event) => {
      const btn = event.currentTarget;
      const next = !btn.classList.contains("on");
      btn.classList.toggle("on", next);
      // 首次开启需要 host 权限：勾上就先申请（用户拒绝则降级为未授权）。
      void apply({ enabled: next }, { requestPermission: next });
    });
    r.querySelector("#ghProxyResetHost")?.addEventListener("click", () => {
      const input = r.querySelector("#ghProxyHost");
      if (input) input.value = ghProxy.DEFAULT_GH_PROXY_HOST;
      void apply({ host: ghProxy.DEFAULT_GH_PROXY_HOST });
    });
    r.querySelector("#ghProxyHost")?.addEventListener("change", async (event) => {
      const check = ghProxy.normalizeProxyHost(event.target.value);
      if (!check.ok) {
        toast("代理地址非法：" + check.error);
        event.target.value = ghProxyCfg().host;
        return;
      }
      event.target.value = check.host;
      const saved = await apply({ host: check.host });
      // 2026-12-04 复核修复（P2-1）：换成新 workers.dev 子域后，精确域权限可能未覆盖——
      // 已启用且权限未授予时主动补申请一次（通配域已授则不打扰用户）。
      if (saved && ghProxyCfg().enabled) {
        const cfgNow = ghProxyCfg();
        const granted = await ghProxyDnr.hasProxyHosts(cfgNow, chrome);
        if (!granted) {
          const req = await ghProxyDnr.requestProxyHosts(cfgNow, chrome);
          if (req.granted) {
            toast("新代理地址权限已授予，重新应用规则");
            void applyGhProxyConfig(host);
          } else {
            toast("新代理地址未授权：加速暂不生效，可稍后点「重新应用」");
          }
        }
      }
    });
    r.querySelectorAll("[data-ghproxy-mode]").forEach((row) => {
      row.addEventListener("click", () => {
        r.querySelectorAll("[data-ghproxy-mode]").forEach((x) =>
          x.classList.toggle("selected", x === row)
        );
        void apply({ mode: row.dataset.ghproxyMode });
      });
    });
    r.querySelector("#ghProxyKey")?.addEventListener("change", (event) => {
      const key = String(event.target.value || "").trim();
      if (key && !ghProxy.validateProxyKey(key)) {
        toast("PROXY_KEY 应为 32 位十六进制");
        return;
      }
      void apply({ key });
    });
    // 2026-12-04 复核新增：页面加速开关（github.com 网页代理的总闸，默认关）。
    r.querySelector("#ghProxyPage")?.addEventListener("click", (event) => {
      const btn = event.currentTarget;
      const next = !btn.classList.contains("on");
      btn.classList.toggle("on", next);
      // 2026-12-05 复核（P2-2）：github.com 权限按生效通道最小化——首次开总开关时不含该域，
      // 开启页面加速后需补申请（总开关已启用时才申请，避免未启用就弹权限）。
      void apply({ pageProxy: next }, { requestPermission: next && ghProxyCfg().enabled === true });
    });
    r.querySelectorAll("[data-ghproxy-ch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        // 页面加速关闭时 gh 通道灰显不可开（main_frame 重定向会改写地址栏）。
        if (
          btn.dataset.ghproxyCh === "gh" &&
          !r.querySelector("#ghProxyPage")?.classList.contains("on")
        ) {
          toast("页面加速未开启：github 网页代理默认关闭，请先打开「页面加速（实验）」");
          return;
        }
        btn.classList.toggle("on");
        const channels = {};
        r.querySelectorAll("[data-ghproxy-ch]").forEach((x) => {
          channels[x.dataset.ghproxyCh] = x.classList.contains("on");
        });
        void apply({ channels });
      });
    });
    r.querySelector("#ghProxyPassBackup")?.addEventListener("click", (event) => {
      const btn = event.currentTarget;
      const next = !btn.classList.contains("on");
      btn.classList.toggle("on", next);
      void apply({ passBackup: next });
    });
    r.querySelector("#ghProxyAuth")?.addEventListener("click", () => {
      const cfg = readGhProxyUi(host);
      const url = ghProxy.authUrlOf(cfg);
      if (!url) {
        toast("认证前需先填写代理地址与 32 位 PROXY_KEY");
        return;
      }
      void apply(cfg);
      try {
        chrome.tabs.create({ url });
        toast("认证页已打开：见到 ✓ 即成功，之后可关闭");
      } catch {
        toast("打开认证页失败，请检查浏览器标签权限");
      }
    });
    r.querySelector("#ghProxyRetry")?.addEventListener("click", () => {
      void apply({}, { requestPermission: true });
    });
  };

  return {
    syncGhProxyFields,
    refreshGhProxyState,
    readGhProxyUi,
    applyGhProxyConfig,
    bindGhProxyControls,
  };
}
