// Cadence Guard v1.2.0 — Content Script
// 1. Surgical YouTube & Reddit Mode (strips Shorts, home feeds, recommendations, end-screen walls)
// 2. Floating Circular Timer Bubble (Shadow DOM, Espresso & Cream, draggable, live combined Phone+PC mins)

(() => {
  if (window.top !== window.self) return;

  const host = window.location.hostname.toLowerCase().replace(/^www\./, '');
  const isYouTube = host === 'youtube.com' || host.endsWith('.youtube.com');
  const isReddit = host === 'reddit.com' || host.endsWith('.reddit.com');

  const STYLE_ID = 'cadence-surgical-style';
  const BUBBLE_HOST_ID = 'cadence-floating-timer-host';

  let latestInfo = null;
  let expanded = false;

  function applySurgicalCss(info) {
    let css = '';

    if (isYouTube && info?.surgicalYoutubeEnabled !== false) {
      css += `
        /* Hide YouTube Shorts everywhere */
        ytd-reel-shelf-renderer,
        ytd-rich-shelf-renderer[is-shorts],
        grid-shelf-view-model,
        a[title="Shorts"],
        ytd-guide-entry-renderer:has(a[title="Shorts"]),
        ytd-mini-guide-entry-renderer[aria-label="Shorts"],
        /* Hide YouTube Home Feed distraction wall */
        ytd-browse[page-subtype="home"] #contents,
        ytd-browse[page-subtype="home"] #chips-wrapper,
        /* Hide Watch Page sidebar recommendations & end-screen rabbit holes */
        #secondary #related,
        ytd-watch-next-secondary-results-renderer,
        .ytp-ce-element,
        .ytp-endscreen-content,
        .ytp-suggestion-set {
          display: none !important;
        }
        /* Center clean video player when sidebar is removed */
        ytd-watch-flexy[flexy] #primary.ytd-watch-flexy {
          max-width: 1120px !important;
          margin: 0 auto !important;
        }
      `;
    }

    if (isReddit && info?.surgicalRedditEnabled !== false) {
      const path = window.location.pathname;
      const isDirectThread = /^\/r\/[^/]+\/comments\//i.test(path);
      if (!isDirectThread) {
        css += `
          shreddit-feed,
          [data-testid="frontpage-feed"],
          .ListingLayout-outerContainer .rpBJOHq2PR60pnwJlUyP0,
          #siteTable {
            opacity: 0.06 !important;
            filter: blur(12px) !important;
            pointer-events: none !important;
          }
        `;
      }
      css += `
        /* Strip Reddit distraction right sidebar promos */
        #right-sidebar-container,
        reddit-recent-pages,
        community-highlight-carousel {
          display: none !important;
        }
      `;
    }

    let styleEl = document.getElementById(STYLE_ID);
    if (!css) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    if (styleEl.textContent !== css) {
      styleEl.textContent = css;
    }
  }

  function formatCompactMins(mins) {
    const m = Math.max(0, Math.round(Number(mins || 0)));
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const rem = m % 60;
      return rem > 0 ? `${h}h${rem}` : `${h}h`;
    }
    return `${m}m`;
  }

  function ensureBubble(info) {
    if (!info?.tracked || info.floatingTimerEnabled === false) {
      const existing = document.getElementById(BUBBLE_HOST_ID);
      if (existing) existing.remove();
      return;
    }
    if (!document.body) return;

    let hostEl = document.getElementById(BUBBLE_HOST_ID);
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = BUBBLE_HOST_ID;
      hostEl.style.position = 'fixed';
      hostEl.style.zIndex = '2147483647';

      // Restore saved drag position or default bottom-right
      const posKey = `cadence_bubble_pos_${host}`;
      let savedPos = null;
      try {
        savedPos = JSON.parse(localStorage.getItem(posKey) || 'null');
      } catch {
        savedPos = null;
      }
      if (savedPos && typeof savedPos.left === 'number' && typeof savedPos.top === 'number') {
        hostEl.style.left = `${Math.max(8, Math.min(window.innerWidth - 70, savedPos.left))}px`;
        hostEl.style.top = `${Math.max(8, Math.min(window.innerHeight - 70, savedPos.top))}px`;
      } else {
        hostEl.style.right = '18px';
        hostEl.style.bottom = '22px';
      }

      const shadow = hostEl.attachShadow({ mode: 'open' });
      shadow.innerHTML = `
        <style>
          .wrap {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            user-select: none;
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            gap: 6px;
          }
          .circle {
            width: 54px;
            height: 54px;
            border-radius: 50%;
            background: rgba(24, 15, 10, 0.78);
            backdrop-filter: blur(8px);
            -webkit-backdrop-filter: blur(8px);
            border: 2.5px solid #889063;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
            color: #FFE7BD;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            cursor: grab;
            transition: transform 0.14s ease, border-color 0.2s ease, opacity 0.2s ease;
            opacity: 0.86;
          }
          .circle:hover {
            opacity: 1;
            transform: scale(1.05);
          }
          .circle:active {
            cursor: grabbing;
          }
          .circle.warn {
            border-color: #E8A64B;
          }
          .circle.danger {
            border-color: #E05A47;
            box-shadow: 0 0 18px rgba(224, 90, 71, 0.55);
          }
          .val {
            font-size: 13px;
            font-weight: 900;
            line-height: 1;
            font-variant-numeric: tabular-nums;
            letter-spacing: -0.02em;
          }
          .sub {
            font-size: 8.5px;
            font-weight: 800;
            opacity: 0.72;
            margin-top: 2px;
            letter-spacing: 0.04em;
            text-transform: uppercase;
          }
          .tip {
            display: none;
            background: rgba(24, 15, 10, 0.94);
            border: 1px solid rgba(255, 231, 189, 0.24);
            border-radius: 12px;
            padding: 9px 12px;
            color: #FFE7BD;
            font-size: 11.5px;
            line-height: 1.45;
            min-width: 185px;
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
          }
          .tip.open {
            display: block;
          }
          .tip-title {
            font-size: 10px;
            font-weight: 800;
            letter-spacing: 0.09em;
            text-transform: uppercase;
            color: #889063;
            margin-bottom: 3px;
          }
          .tip-row {
            font-variant-numeric: tabular-nums;
            font-weight: 700;
          }
          .tip-muted {
            font-size: 10.5px;
            opacity: 0.72;
            margin-top: 2px;
          }
        </style>
        <div class="wrap">
          <div id="tip" class="tip">
            <div id="tipTitle" class="tip-title">CADENCE TIMER</div>
            <div id="tipMain" class="tip-row">—</div>
            <div id="tipSplit" class="tip-muted">—</div>
          </div>
          <div id="circle" class="circle" title="Cadence Live Timer (Drag to move · Click for details)">
            <span id="val" class="val">0m</span>
            <span id="sub" class="sub">TODAY</span>
          </div>
        </div>
      `;

      // Drag + click handling
      const circle = shadow.getElementById('circle');
      let dragging = false;
      let moved = false;
      let startX = 0;
      let startY = 0;
      let origLeft = 0;
      let origTop = 0;

      circle.addEventListener('pointerdown', (e) => {
        dragging = true;
        moved = false;
        const rect = hostEl.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        origLeft = rect.left;
        origTop = rect.top;
        circle.setPointerCapture(e.pointerId);
      });

      circle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (!moved) return;
        const nextLeft = Math.max(8, Math.min(window.innerWidth - 62, origLeft + dx));
        const nextTop = Math.max(8, Math.min(window.innerHeight - 62, origTop + dy));
        hostEl.style.left = `${nextLeft}px`;
        hostEl.style.top = `${nextTop}px`;
        hostEl.style.right = 'auto';
        hostEl.style.bottom = 'auto';
      });

      circle.addEventListener('pointerup', () => {
        if (!dragging) return;
        dragging = false;
        if (moved) {
          const rect = hostEl.getBoundingClientRect();
          try {
            localStorage.setItem(posKey, JSON.stringify({ left: rect.left, top: rect.top }));
          } catch {
            // Ignore
          }
        } else {
          expanded = !expanded;
          const tip = shadow.getElementById('tip');
          if (tip) tip.classList.toggle('open', expanded);
        }
      });

      document.body.appendChild(hostEl);
    }

    const shadow = hostEl.shadowRoot;
    if (!shadow) return;

    const circle = shadow.getElementById('circle');
    const val = shadow.getElementById('val');
    const sub = shadow.getElementById('sub');
    const tipTitle = shadow.getElementById('tipTitle');
    const tipMain = shadow.getElementById('tipMain');
    const tipSplit = shadow.getElementById('tipSplit');

    const combined = Number(info.combinedMins || 0);
    const limit = Number(info.limitMins || 0);
    const ratio = limit > 0 ? combined / limit : 0;

    circle.classList.toggle('warn', ratio >= 0.6 && ratio < 0.85);
    circle.classList.toggle('danger', ratio >= 0.85);

    val.textContent = formatCompactMins(combined);
    sub.textContent = limit > 0 ? `/${formatCompactMins(limit)}` : 'USED';

    tipTitle.textContent = `${info.label || host} · ${info.strict ? 'HARD LOCK' : 'TRACKED'}`;
    tipMain.textContent =
      limit > 0
        ? `${combined}m / ${limit}m (${Math.max(0, limit - combined)}m left)`
        : `${combined}m used today`;
    tipSplit.textContent =
      info.phoneMins > 0
        ? `Phone ${info.phoneMins}m + Laptop ${info.laptopMins}m`
        : `Laptop ${info.laptopMins}m today · AFK paused`;
  }

  function refreshFromBackground() {
    try {
      chrome.runtime.sendMessage(
        { type: 'GET_TAB_TIMER_INFO', url: window.location.href },
        (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) return;
          latestInfo = res;
          applySurgicalCss(res);
          ensureBubble(res);
        }
      );
    } catch {
      // Extension context invalidated during reload
    }
  }

  // Apply surgical CSS immediately before DOM paints to prevent Shorts/Feed flash
  applySurgicalCss({ surgicalYoutubeEnabled: true, surgicalRedditEnabled: true });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshFromBackground, { once: true });
  } else {
    refreshFromBackground();
  }

  // Re-check on SPA navigation (YouTube & Reddit are SPAs) and every 15s for live timer
  let lastHref = window.location.href;
  setInterval(() => {
    if (window.location.href !== lastHref) {
      lastHref = window.location.href;
      if (latestInfo) applySurgicalCss(latestInfo);
    }
    refreshFromBackground();
  }, 15_000);

  window.addEventListener('yt-navigate-finish', () => {
    if (latestInfo) applySurgicalCss(latestInfo);
    refreshFromBackground();
  });
})();
