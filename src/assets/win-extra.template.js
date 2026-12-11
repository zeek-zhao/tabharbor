// R1（2026-12-11）三宿主 HTML 去重：模板以 ES Module 字符串承载（C11 主动出站红线：运行时不 fetch 任何资源）。
// 内容 = 原独立 HTML 的可解析片段，由 shell.js 经 template 元素装配。
export const WIN_EXTRA_HTML = `<div id="win-ctrl" class="win-ctrl" data-anchor="#titlebar" data-at="beforeend">
  <button id="btnMin" class="tbtn" data-label="最小化" data-act="min">
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
    >
      <path d="M5 12h14" />
    </svg>
  </button>
  <button id="btnMax" class="tbtn" data-label="最大化" data-act="max">
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
    >
      <rect x="5" y="5" width="14" height="14" rx="1" />
    </svg>
  </button>
  <button id="btnClose" class="tbtn" data-label="关闭" data-act="close">
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  </button>
</div>

<button
  id="btnPip"
  class="tbtn"
  data-label="置顶（窗口原位不动）"
  data-act="pip"
  title="置顶（窗口原位不动）"
  data-anchor="#quickbar"
  data-at="beforeend"
>
  <svg
    viewBox="0 0 24 24"
    width="14"
    height="14"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d="M12 17v5M9 3h6l-1 6 3 3H7l3-3-1-6Z" />
  </svg>
</button>`;
