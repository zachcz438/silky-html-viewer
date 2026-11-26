(function () {
  'use strict';

  // ==================== 1. ENVIRONMENT & OS DETECTION ====================
  const ua = navigator.userAgent || '';
  const ENV = {
    isWeChat: /MicroMessenger/i.test(ua),
    isIOS: /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    isAndroid: /Android|Adr/i.test(ua),
    isHarmony: /HarmonyOS|ArkWeb/i.test(ua),
    isStandalone: window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
  };
  ENV.isMobile = ENV.isIOS || ENV.isAndroid || ENV.isHarmony || window.innerWidth < 768;

  const ACCENT_PALETTE = ['#07C160', '#2563EB', '#8B5CF6', '#EC4899', '#F59E0B', '#06B6D4', '#EF4444'];
  const VIEWPORT_LABELS = {
    auto: '手机自适应',
    desktop: '电脑宽屏 (1280px)',
    slide: '16:9 演示画布',
    tablet: '平板视口 (768px)'
  };

  // ==================== 2. INDEXEDDB LOCAL VAULT ====================
  const DB_NAME = 'SilkyHtmlVault';
  const DB_VERSION = 1;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('files')) {
          const store = db.createObjectStore('files', { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('inbox')) {
          db.createObjectStore('inbox', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  const Vault = {
    async list() {
      try {
        const db = await openDB();
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('files', 'readonly');
          const req = tx.objectStore('files').getAll();
          req.onsuccess = () => {
            db.close();
            const items = req.result || [];
            items.sort((a, b) => {
              if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
              return (b.updatedAt || 0) - (a.updatedAt || 0);
            });
            resolve(items);
          };
          req.onerror = () => { db.close(); reject(req.error); };
        });
      } catch (e) {
        return [];
      }
    },

    async save(doc) {
      try {
        const db = await openDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction('files', 'readwrite');
          tx.objectStore('files').put(doc);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        });
      } catch (e) {
        console.warn('Vault save warning:', e);
      }
    },

    async remove(id) {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('files', 'readwrite');
        tx.objectStore('files').delete(id);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      });
    },

    async consumeInbox() {
      try {
        const db = await openDB();
        const item = await new Promise((resolve) => {
          const tx = db.transaction('inbox', 'readwrite');
          const store = tx.objectStore('inbox');
          const getReq = store.get('incoming');
          getReq.onsuccess = () => {
            if (getReq.result) store.delete('incoming');
            resolve(getReq.result || null);
          };
          getReq.onerror = () => resolve(null);
        });
        db.close();
        return item;
      } catch (e) {
        return null;
      }
    }
  };

  // ==================== 3. SMART ENCODING & HTML ENHANCER ====================
  function decodeHtmlBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }

    // Peek ASCII header for explicit charset declaration
    const headBytes = bytes.subarray(0, Math.min(bytes.length, 2048));
    let asciiPeek = '';
    for (let i = 0; i < headBytes.length; i++) {
      asciiPeek += String.fromCharCode(headBytes[i]);
    }
    const charsetMatch = asciiPeek.match(/charset\s*=\s*["']?\s*([a-zA-Z0-9_-]+)/i);
    const declared = charsetMatch ? charsetMatch[1].toLowerCase() : '';

    if (declared === 'gbk' || declared === 'gb2312' || declared === 'gb18030') {
      try { return new TextDecoder('gb18030').decode(bytes); } catch (e) {}
    }
    if (declared === 'big5') {
      try { return new TextDecoder('big5').decode(bytes); } catch (e) {}
    }

    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try {
        return new TextDecoder('gb18030').decode(bytes);
      } catch (e2) {
        return new TextDecoder('utf-8').decode(bytes);
      }
    }
  }

  function extractHtmlTitle(html, fallbackName) {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch && titleMatch[1]) {
      const cleaned = titleMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (cleaned && cleaned.toLowerCase() !== 'document' && cleaned.toLowerCase() !== 'untitled') {
        return cleaned.slice(0, 60);
      }
    }
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match && h1Match[1]) {
      const cleaned = h1Match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (cleaned) return cleaned.slice(0, 60);
    }
    if (fallbackName) {
      return fallbackName.replace(/\.(html?|xhtml|mhtml?|txt)$/i, '');
    }
    return '未命名 HTML 页面';
  }

  function detectPreferredViewport(html) {
    if (!ENV.isMobile) return 'auto';
    const hasViewportMeta = /<meta[^>]+name\s*=\s*["']viewport["']/i.test(html);
    const hasHardWideBody = /body\s*\{[^}]*min-width\s*:\s*(9\d\d|1\d{3})px/i.test(html);
    if (hasHardWideBody) return 'desktop';
    if (!hasViewportMeta && /(min-width\s*:\s*1\d{3}px|width\s*:\s*1(024|200|280|440)px)/i.test(html)) {
      return 'desktop';
    }
    return 'auto';
  }

  function wrapPlainTextIfNeeded(raw, fileName) {
    const trimmed = raw.trim();
    if (/^\s*<(!doctype|html|head|body|svg|div|section|main|article|style|script|h[1-6]|p|table|canvas)/i.test(trimmed)) {
      return raw;
    }
    // Plain text fallback wrapped cleanly
    const escaped = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const title = (fileName || '文本预览').replace(/[<>&"]/g, '');
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:-apple-system,sans-serif;padding:20px;line-height:1.65;white-space:pre-wrap;word-break:break-word;color:#1f2937;background:#fff;}</style></head><body>${escaped}</body></html>`;
  }

  function prepareHtmlForFrame(rawHtml, viewportMode) {
    let html = rawHtml;

    // Fix protocol-relative URLs when opened under special origins
    if (window.location.protocol === 'file:') {
      html = html.replace(/(src|href)\s*=\s*(["'])\/\//gi, '$1=$2https://');
    }

    const hasViewport = /<meta[^>]+name\s*=\s*["']viewport["']/i.test(html);
    const viewportInjection = (viewportMode === 'auto' && !hasViewport)
      ? '<meta name="viewport" content="width=device-width, initial-scale=1.0">'
      : '';

    // Safe Storage shim so strict WebViews / Private Mode never crash AI apps calling localStorage
    const compatGuard = `<script>(function(){try{var s=window.localStorage;s.getItem('__t');}catch(e){var m={};var shim={getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[k]=String(v);},removeItem:function(k){delete m[k];},clear:function(){m={};},key:function(i){return Object.keys(m)[i]||null;},get length(){return Object.keys(m).length;}};try{Object.defineProperty(window,'localStorage',{value:shim});Object.defineProperty(window,'sessionStorage',{value:shim});}catch(_){}}})();<\/script>${viewportInjection}`;

    if (/<head[^>]*>/i.test(html)) {
      return html.replace(/<head([^>]*)>/i, `<head$1>${compatGuard}`);
    }
    if (/<html[^>]*>/i.test(html)) {
      return html.replace(/<html([^>]*)>/i, `<html$1><head>${compatGuard}</head>`);
    }
    return `<!DOCTYPE html><html><head><meta charset="UTF-8">${compatGuard}</head><body>${html}</body></html>`;
  }

  // ==================== 4. URL HASH COMPRESSION (#v= DIRECT LINK) ====================
  const MODE_TO_CODE = { auto: 'a', desktop: 'd', slide: 's', tablet: 't' };
  const CODE_TO_MODE = { a: 'auto', d: 'desktop', s: 'slide', t: 'tablet' };

  function uint8ToBase64Url(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToUint8(b64url) {
    let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  async function encodeShareHash(html, viewportMode) {
    const modeCode = MODE_TO_CODE[viewportMode] || 'a';
    const rawBytes = new TextEncoder().encode(html);

    if (typeof CompressionStream === 'function') {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const compressedBuf = await new Response(cs.readable).arrayBuffer();
      const encoded = uint8ToBase64Url(new Uint8Array(compressedBuf));
      return `#v=${modeCode}.${encoded}`;
    }

    return `#b=${modeCode}.${uint8ToBase64Url(rawBytes)}`;
  }

  async function decodeShareHash(hashStr) {
    if (!hashStr || (hashStr.indexOf('#v=') !== 0 && hashStr.indexOf('#b=') !== 0)) return null;
    const isCompressed = hashStr.indexOf('#v=') === 0;
    const body = hashStr.slice(3);
    let mode = 'auto';
    let payload = body;
    if (body.length > 2 && body[1] === '.') {
      mode = CODE_TO_MODE[body[0]] || 'auto';
      payload = body.slice(2);
    }
    const bytes = base64UrlToUint8(payload);
    if (isCompressed) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('当前系统版本较低，暂不支持解压直达链接');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(bytes);
      writer.close();
      const outBuf = await new Response(ds.readable).arrayBuffer();
      return { html: new TextDecoder('utf-8').decode(outBuf), viewportMode: mode };
    }
    return { html: new TextDecoder('utf-8').decode(bytes), viewportMode: mode };
  }

  // ==================== 5. UI STATE & DOM ELEMENTS ====================
  const state = {
    vaultItems: [],
    searchQuery: '',
    currentDoc: null, // { id, title, fileName, content, size, viewportMode, isDemo, isShared }
    darkFilter: false,
    viewerOpen: false,
    pushedHistory: false,
    activeMenuDocId: null
  };

  const els = {
    fileInput: document.getElementById('fileInput'),
    openFileBtn: document.getElementById('openFileBtn'),
    openFileSub: document.getElementById('openFileSub'),
    pasteCodeBtn: document.getElementById('pasteCodeBtn'),
    guideBtn: document.getElementById('guideBtn'),
    wxTipCard: document.getElementById('wxTipCard'),
    wxTipBadge: document.getElementById('wxTipBadge'),
    wxTipText: document.getElementById('wxTipText'),
    wxTipClose: document.getElementById('wxTipClose'),
    vaultCount: document.getElementById('vaultCount'),
    searchBar: document.getElementById('searchBar'),
    searchInput: document.getElementById('searchInput'),
    vaultList: document.getElementById('vaultList'),
    demoList: document.getElementById('demoList'),
    dropOverlay: document.getElementById('dropOverlay'),
    // Viewer
    viewerStage: document.getElementById('viewerStage'),
    viewerIframe: document.getElementById('viewerIframe'),
    viewerHudPill: document.getElementById('viewerHudPill'),
    floatingOrb: document.getElementById('floatingOrb'),
    orbBackdrop: document.getElementById('orbBackdrop'),
    orbPanel: document.getElementById('orbPanel'),
    orbDocTitle: document.getElementById('orbDocTitle'),
    vpBtns: document.querySelectorAll('.vp-btn'),
    actReload: document.getElementById('actReload'),
    actShare: document.getElementById('actShare'),
    actSource: document.getElementById('actSource'),
    actDark: document.getElementById('actDark'),
    actDownload: document.getElementById('actDownload'),
    actSaveVault: document.getElementById('actSaveVault'),
    orbHomeBtn: document.getElementById('orbHomeBtn'),
    // Sheets & Toast
    sheetBackdrop: document.getElementById('sheetBackdrop'),
    codeSheet: document.getElementById('codeSheet'),
    codeSheetTitle: document.getElementById('codeSheetTitle'),
    codeTextarea: document.getElementById('codeTextarea'),
    codePrimaryBtn: document.getElementById('codePrimaryBtn'),
    codeCopyBtn: document.getElementById('codeCopyBtn'),
    codeCloseBtn: document.getElementById('codeCloseBtn'),
    itemMenuSheet: document.getElementById('itemMenuSheet'),
    itemMenuTitle: document.getElementById('itemMenuTitle'),
    itemMenuClose: document.getElementById('itemMenuClose'),
    menuPinBtn: document.getElementById('menuPinBtn'),
    menuRenameBtn: document.getElementById('menuRenameBtn'),
    menuShareBtn: document.getElementById('menuShareBtn'),
    menuDownloadBtn: document.getElementById('menuDownloadBtn'),
    menuDeleteBtn: document.getElementById('menuDeleteBtn'),
    guideSheet: document.getElementById('guideSheet'),
    guideCloseBtn: document.getElementById('guideCloseBtn'),
    guideBody: document.getElementById('guideBody'),
    toast: document.getElementById('toast')
  };

  // ==================== 6. TOAST & HUD HELPERS ====================
  let toastTimer = null;
  function showToast(msg, duration = 2200) {
    clearTimeout(toastTimer);
    els.toast.textContent = msg;
    els.toast.classList.add('show');
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), duration);
  }

  let hudTimer = null;
  function showViewerHud(msg) {
    clearTimeout(hudTimer);
    els.viewerHudPill.textContent = msg;
    els.viewerHudPill.classList.add('visible');
    hudTimer = setTimeout(() => els.viewerHudPill.classList.remove('visible'), 1900);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return (bytes || 0) + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function formatTimeAgo(ts) {
    if (!ts) return '';
    const diff = Math.max(0, Date.now() - ts);
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return '刚刚';
    if (mins < 60) return `${mins} 分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} 天前`;
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function hashString(str) {
    let h = 2166136261;
    const step = Math.max(1, Math.floor(str.length / 500));
    for (let i = 0; i < str.length; i += step) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    return ok;
  }

  // ==================== 7. OS-ADAPTIVE FILE INPUT & WECHAT GUIDE ====================
  function configurePlatformAdapters() {
    if (ENV.isIOS) {
      // Skips iOS "Photo Library / Take Photo" sheet -> jumps directly to iOS Files app!
      els.fileInput.setAttribute('accept', '.html,.htm,.xhtml,.svg,.mht,.mhtml,text/html,application/xhtml+xml,text/plain');
      els.openFileSub.textContent = 'iOS 专属直连「文件」App · 自动存书架下次一点秒开';
    } else if (ENV.isAndroid || ENV.isHarmony) {
      // Prevents Android / HarmonyOS vendor file pickers from greying out .html in Download/WeiXin
      els.fileInput.removeAttribute('accept');
      els.openFileSub.textContent = '全机型兼容无置灰 · 支持 Download/WeiXin 目录秒选';
    } else {
      els.fileInput.setAttribute('accept', '.html,.htm,.xhtml,.svg,text/html,text/plain');
      els.openFileSub.textContent = '支持点击选择或直接将 .html 文件拖拽到窗口任意位置';
    }

    // Smart OS-specific WeChat quick tip
    const dismissed = localStorage.getItem('silky_hide_wxtip') === '1';
    if (!dismissed) {
      els.wxTipCard.classList.remove('hidden');
      if (ENV.isIOS) {
        els.wxTipBadge.textContent = ENV.isWeChat ? 'iOS 微信技巧' : 'iPhone 技巧';
        els.wxTipText.innerHTML = '微信收到 <strong>.html</strong> 附件？先点附件 → 右上角 <strong>···</strong> → <strong>存储到“文件”</strong>，再点下方绿色按钮即可满血运行（建议点右上角设为<strong>浮窗</strong>，以后随时秒开）。';
      } else if (ENV.isAndroid || ENV.isHarmony) {
        els.wxTipBadge.textContent = ENV.isWeChat ? '安卓微信技巧' : '安卓技巧';
        els.wxTipText.innerHTML = '微信收到 <strong>.html</strong> 附件？先点附件 → 右上角 <strong>···</strong> → <strong>保存到手机</strong>，再点下方按钮在「最近 / Download/WeiXin」选中即开（建议设为微信<strong>浮窗</strong>）。';
      } else {
        els.wxTipBadge.textContent = '丝滑提示';
        els.wxTipText.innerHTML = '直接把微信电脑版收到的 <strong>.html</strong> 拖入此页面即可秒开；点击悬浮球还能生成<strong>微信免传直达链接</strong>发给手机直接看！';
      }
    }

    // Populate Guide Modal dynamically
    els.guideBody.innerHTML = `
      <div class="guide-box">
        <h4>🍎 iPhone / iPad 微信最顺手用法</h4>
        1. 将本页点微信右上角 <strong>「···」→「浮窗」</strong>（或收藏）。<br>
        2. 聊天里收到 <code>.html</code> 文件：点开它 → 右上角 <strong>「···」→「存储到“文件”」</strong>。<br>
        3. 滑出微信浮窗回到本页，点<strong>「选择 HTML 文件秒开」</strong>直接进文件列表点选即可。<br>
        4. <strong>打开过一次后会自动保存在本页书架里</strong>，以后连选文件都不用，进来一点就开！
      </div>
      <div class="guide-box">
        <h4>🤖 安卓 / 鸿蒙微信最顺手用法</h4>
        1. 同样将本页加入微信右上角 <strong>「浮窗」</strong>（或「添加到桌面」成为独立图标）。<br>
        2. 聊天收到 <code>.html</code>：点开 → 右上角 <strong>「···」→「保存到手机」</strong>（默认在 <code>Download/WeiXin</code>）。<br>
        3. 在本页点绿色大按钮，在系统文件「最近」或「下载」里一点即开，已针对小米/华为/OPPO/vivo做防置灰优化。
      </div>
      <div class="guide-box">
        <h4>⚡ 终极黑科技：发给别人“微信里一点直接看”</h4>
        打开任意中小型 HTML 后，点击右下角<strong>悬浮球 →「直达链接」</strong>，系统会将整个网页代码无损压缩编码进网址 <code>#v=...</code> 中。<br>
        把生成的链接发到微信聊天，<strong>对方点开链接 0 秒直接全屏看到渲染好的交互网页</strong>，完全不用存文件！
      </div>
    `;
  }

  // ==================== 8. VIEWPORT SCALING ENGINE ====================
  function applyViewportLayout() {
    if (!state.currentDoc) return;
    const mode = state.currentDoc.viewportMode || 'auto';
    const stageW = els.viewerStage.clientWidth || window.innerWidth;
    const stageH = els.viewerStage.clientHeight || window.innerHeight;
    const iframe = els.viewerIframe;

    els.viewerStage.classList.toggle('mode-slide', mode === 'slide');

    if (mode === 'desktop' && stageW < 1280) {
      const scale = stageW / 1280;
      iframe.style.width = '1280px';
      iframe.style.height = Math.ceil(stageH / scale) + 'px';
      iframe.style.transform = `scale(${scale})`;
    } else if (mode === 'tablet' && stageW < 768) {
      const scale = stageW / 768;
      iframe.style.width = '768px';
      iframe.style.height = Math.ceil(stageH / scale) + 'px';
      iframe.style.transform = `scale(${scale})`;
    } else if (mode === 'slide') {
      const pad = stageW < 600 ? 8 : 24;
      const availW = Math.max(200, stageW - pad * 2);
      const availH = Math.max(150, stageH - pad * 2);
      const scale = Math.min(availW / 1280, availH / 720);
      iframe.style.width = '1280px';
      iframe.style.height = '720px';
      iframe.style.transform = `scale(${scale})`;
    } else {
      iframe.style.width = '100%';
      iframe.style.height = '100%';
      iframe.style.transform = 'none';
    }

    els.vpBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.vp === mode);
    });
  }

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (state.viewerOpen) applyViewportLayout();
    }).observe(els.viewerStage);
  }
  window.addEventListener('resize', () => {
    if (state.viewerOpen) applyViewportLayout();
    OrbController.clampToScreen();
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      if (state.viewerOpen) applyViewportLayout();
    });
  }

  // ==================== 9. VIEWER OPEN / CLOSE / RENDER ====================
  function renderIframeContent(doc) {
    const prepared = prepareHtmlForFrame(doc.content, doc.viewportMode || 'auto');
    applyViewportLayout();
    els.viewerIframe.srcdoc = prepared;
    els.orbDocTitle.textContent = doc.title || 'HTML 预览';
    document.title = doc.title ? `${doc.title} · HTML预览` : '丝滑 HTML 预览器';
    els.actSaveVault.style.display = (doc.isDemo || doc.isShared) ? 'flex' : 'none';
  }

  function openDocument(doc, options = {}) {
    state.currentDoc = doc;
    state.viewerOpen = true;
    OrbController.closeMenu();

    document.body.classList.add('viewer-active');
    renderIframeContent(doc);
    OrbController.wake();

    if (!options.fromDirectHash && !state.pushedHistory) {
      try {
        history.pushState({ silkyViewer: true }, '');
        state.pushedHistory = true;
      } catch (e) {}
    }

    if (options.hudMessage) {
      setTimeout(() => showViewerHud(options.hudMessage), 180);
    }
  }

  function closeViewer(fromPopState = false) {
    if (!state.viewerOpen) return;
    OrbController.closeMenu();
    state.viewerOpen = false;
    document.documentElement.classList.remove('direct-view-boot');
    document.body.classList.remove('viewer-active');
    document.title = '丝滑 HTML 预览器';

    // Clear hash if opened from #v= direct link
    if (window.location.hash.startsWith('#v=') || window.location.hash.startsWith('#b=')) {
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      } catch (e) {}
    }

    if (!fromPopState && state.pushedHistory) {
      state.pushedHistory = false;
      try { history.back(); } catch (e) {}
    } else {
      state.pushedHistory = false;
    }

    // Release iframe active animation/audio after transition completes
    setTimeout(() => {
      if (!state.viewerOpen) {
        els.viewerIframe.srcdoc = '<!DOCTYPE html><html><body style="background:#fff"></body></html>';
      }
    }, 300);
  }

  window.addEventListener('popstate', () => {
    if (state.viewerOpen) {
      closeViewer(true);
    }
  });

  async function ingestHtmlContent(rawText, fileName = '页面.html', sourceType = 'file') {
    const content = wrapPlainTextIfNeeded(rawText, fileName);
    const title = extractHtmlTitle(content, fileName);
    const sig = hashString(content);
    const existing = state.vaultItems.find((item) => item.sig === sig || (fileName && item.fileName === fileName && sourceType === 'file'));

    const autoVp = detectPreferredViewport(content);
    const viewportMode = existing ? (existing.viewportMode || autoVp) : autoVp;

    const doc = {
      id: existing ? existing.id : ('doc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
      sig,
      title: existing && existing.customTitle ? existing.title : title,
      customTitle: existing ? Boolean(existing.customTitle) : false,
      fileName: fileName || `${title}.html`,
      content,
      size: new Blob([content]).size,
      updatedAt: Date.now(),
      pinned: existing ? Boolean(existing.pinned) : false,
      viewportMode,
      accent: existing ? existing.accent : ACCENT_PALETTE[Math.abs(parseInt(sig, 36) || 0) % ACCENT_PALETTE.length]
    };

    await Vault.save(doc);
    await refreshVaultList();

    const hudMsg = (!existing && viewportMode === 'desktop')
      ? '已自动启用电脑宽屏缩放 · 右下角可切换'
      : `${VIEWPORT_LABELS[viewportMode]} · 右下角悬浮球可调设置`;

    openDocument(doc, { hudMessage: hudMsg });
  }

  async function handleSelectedFile(file) {
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const decoded = decodeHtmlBuffer(buffer);
      if (!decoded || !decoded.trim()) {
        showToast('文件内容为空');
        return;
      }
      await ingestHtmlContent(decoded, file.name, 'file');
    } catch (err) {
      showToast('读取文件失败，请重试');
    }
  }

  // ==================== 10. RENDER HOME LIBRARY & DEMOS ====================
  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  async function refreshVaultList() {
    state.vaultItems = await Vault.list();
    els.vaultCount.textContent = String(state.vaultItems.length);
    els.searchBar.classList.toggle('hidden', state.vaultItems.length < 4);

    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? state.vaultItems.filter((it) => (it.title || '').toLowerCase().includes(q) || (it.fileName || '').toLowerCase().includes(q))
      : state.vaultItems;

    if (state.vaultItems.length === 0) {
      els.vaultList.innerHTML = `<div class="empty-vault">打开过的 HTML 会自动保存在这里（纯手机本地存储，零上传、断网秒开）。<br>下次进微信浮窗<strong>直接点一下就能看</strong>。</div>`;
      return;
    }

    if (filtered.length === 0) {
      els.vaultList.innerHTML = `<div class="empty-vault">没有找到匹配「${escapeHtml(state.searchQuery)}」的本地文件</div>`;
      return;
    }

    els.vaultList.innerHTML = filtered.map((item) => {
      const vpBadge = item.viewportMode && item.viewportMode !== 'auto'
        ? `<span class="vp-tag">${item.viewportMode === 'desktop' ? '宽屏' : item.viewportMode === 'slide' ? '16:9' : '平板'}</span>`
        : '';
      const pinBadge = item.pinned ? `<span class="pin-tag">置顶</span>` : '';
      return `
        <div class="file-card" data-doc-id="${escapeHtml(item.id)}">
          <div class="file-avatar" style="background:${escapeHtml(item.accent || '#07C160')}">&lt;/&gt;</div>
          <div class="file-info">
            <div class="file-name-row">
              ${pinBadge}
              <div class="file-title">${escapeHtml(item.title)}</div>
              ${vpBadge}
            </div>
            <div class="file-meta">${escapeHtml(item.fileName || '本地页面')} · ${formatBytes(item.size)} · ${formatTimeAgo(item.updatedAt)}</div>
          </div>
          <button class="card-more-btn" data-more-id="${escapeHtml(item.id)}" aria-label="更多操作">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
          </button>
        </div>
      `;
    }).join('');
  }

  function renderDemoCards() {
    const demos = window.SILKY_DEMOS || [];
    els.demoList.innerHTML = demos.map((d) => `
      <div class="file-card" data-demo-id="${escapeHtml(d.id)}">
        <div class="file-avatar" style="background:${escapeHtml(d.accent)}">✦</div>
        <div class="file-info">
          <div class="file-name-row">
            <span class="pin-tag" style="color:${escapeHtml(d.accent)};background:${escapeHtml(d.accent)}18">${escapeHtml(d.badge)}</span>
            <div class="file-title">${escapeHtml(d.title)}</div>
          </div>
          <div class="file-meta">${escapeHtml(d.subtitle)}</div>
        </div>
      </div>
    `).join('');
  }

  // ==================== 11. DRAGGABLE MAGNETIC FLOATING ORB ====================
  const OrbController = (function () {
    let isOpen = false;
    let isDragging = false;
    let moved = false;
    let startX = 0, startY = 0;
    let orbLeft = 0, orbTop = 0;
    let snapSide = 'right';
    let idleTimer = null;

    function initPosition() {
      const saved = JSON.parse(localStorage.getItem('silky_orb_pos') || 'null');
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (saved && typeof saved.yRatio === 'number') {
        snapSide = saved.side === 'left' ? 'left' : 'right';
        orbTop = Math.min(vh - 96, Math.max(64, Math.round(saved.yRatio * vh)));
      } else {
        snapSide = 'right';
        orbTop = Math.max(80, vh - 140);
      }
      orbLeft = snapSide === 'left' ? 14 : (vw - 46 - 14);
      applyPos();
    }

    function applyPos() {
      els.floatingOrb.style.right = 'auto';
      els.floatingOrb.style.bottom = 'auto';
      els.floatingOrb.style.left = orbLeft + 'px';
      els.floatingOrb.style.top = orbTop + 'px';
      els.floatingOrb.classList.toggle('snap-left', snapSide === 'left');
      els.floatingOrb.classList.toggle('snap-right', snapSide === 'right');
    }

    function clampToScreen() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      orbTop = Math.min(Math.max(56, orbTop), Math.max(56, vh - 96));
      orbLeft = snapSide === 'left' ? 14 : Math.max(14, vw - 60);
      applyPos();
      if (isOpen) positionPanel();
    }

    function wake() {
      clearTimeout(idleTimer);
      els.floatingOrb.classList.remove('idle');
      if (!isOpen && !isDragging) {
        idleTimer = setTimeout(() => {
          if (!isOpen && !isDragging) els.floatingOrb.classList.add('idle');
        }, 2800);
      }
    }

    function positionPanel() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const panelW = 268;
      const panelH = 310;

      let left = snapSide === 'right' ? (orbLeft + 46 - panelW) : orbLeft;
      left = Math.max(12, Math.min(vw - panelW - 12, left));

      let top = orbTop - panelH - 12;
      let originY = 'bottom';
      if (top < 54) {
        top = Math.min(vh - panelH - 16, orbTop + 56);
        originY = 'top';
      }
      const originX = snapSide === 'right' ? 'right' : 'left';
      els.orbPanel.style.transformOrigin = `${originX} ${originY}`;
      els.orbPanel.style.left = left + 'px';
      els.orbPanel.style.top = Math.max(12, top) + 'px';
    }

    function openMenu() {
      isOpen = true;
      clearTimeout(idleTimer);
      els.floatingOrb.classList.remove('idle');
      els.floatingOrb.classList.add('menu-open');
      positionPanel();
      els.orbBackdrop.classList.add('open');
      els.orbPanel.classList.add('open');
    }

    function closeMenu() {
      isOpen = false;
      els.floatingOrb.classList.remove('menu-open');
      els.orbBackdrop.classList.remove('open');
      els.orbPanel.classList.remove('open');
      wake();
    }

    function toggleMenu() {
      if (isOpen) closeMenu();
      else openMenu();
    }

    function onDragStart(clientX, clientY) {
      isDragging = true;
      moved = false;
      startX = clientX - orbLeft;
      startY = clientY - orbTop;
      clearTimeout(idleTimer);
      els.floatingOrb.classList.remove('idle');
    }

    function onDragMove(clientX, clientY) {
      if (!isDragging) return;
      const nextL = clientX - startX;
      const nextT = clientY - startY;
      if (!moved && Math.hypot(nextL - orbLeft, nextT - orbTop) > 6) {
        moved = true;
        if (isOpen) closeMenu();
        els.floatingOrb.classList.add('dragging');
        document.body.classList.add('is-dragging-orb');
      }
      if (moved) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        orbLeft = Math.max(8, Math.min(vw - 54, nextL));
        orbTop = Math.max(44, Math.min(vh - 64, nextT));
        applyPos();
      }
    }

    function onDragEnd() {
      if (!isDragging) return;
      isDragging = false;
      els.floatingOrb.classList.remove('dragging');
      document.body.classList.remove('is-dragging-orb');

      if (moved) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        snapSide = (orbLeft + 23) < vw / 2 ? 'left' : 'right';
        orbLeft = snapSide === 'left' ? 14 : (vw - 60);
        applyPos();
        try {
          localStorage.setItem('silky_orb_pos', JSON.stringify({ side: snapSide, yRatio: orbTop / vh }));
        } catch (e) {}
        wake();
      } else {
        toggleMenu();
      }
    }

    // Touch events (100% reliable across iOS WKWebView & Android XWeb)
    els.floatingOrb.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      if (t) onDragStart(t.clientX, t.clientY);
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
      if (!isDragging) return;
      const t = e.touches[0];
      if (t) {
        onDragMove(t.clientX, t.clientY);
        if (moved && e.cancelable) e.preventDefault();
      }
    }, { passive: false });

    window.addEventListener('touchend', () => {
      if (isDragging) onDragEnd();
    });
    window.addEventListener('touchcancel', () => {
      if (isDragging) onDragEnd();
    });

    // Mouse events for PC WeChat / Desktop browsers
    els.floatingOrb.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      onDragStart(e.clientX, e.clientY);
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (isDragging) onDragMove(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', () => {
      if (isDragging) onDragEnd();
    });

    els.orbBackdrop.addEventListener('click', closeMenu);
    els.orbBackdrop.addEventListener('touchstart', (e) => {
      e.preventDefault();
      closeMenu();
    }, { passive: false });

    initPosition();
    return { wake, closeMenu, clampToScreen };
  })();

  // ==================== 12. BOTTOM SHEETS & ACTIONS ====================
  let codeSheetMode = 'paste'; // 'paste' | 'source'

  function closeAllSheets() {
    els.sheetBackdrop.classList.remove('open');
    els.codeSheet.classList.remove('open');
    els.itemMenuSheet.classList.remove('open');
    els.guideSheet.classList.remove('open');
    els.codeTextarea.blur();
  }

  function openCodeSheet(mode) {
    codeSheetMode = mode;
    closeAllSheets();
    els.sheetBackdrop.classList.add('open');
    els.codeSheet.classList.add('open');
    if (mode === 'paste') {
      els.codeSheetTitle.textContent = '粘贴 HTML 源码直接预览';
      els.codeTextarea.value = '';
      els.codeTextarea.placeholder = '在此粘贴完整的 <!DOCTYPE html>... 或任意 HTML 片段（比如 AI 生成的网页代码）';
      els.codePrimaryBtn.textContent = '立即丝滑渲染';
      els.codeCopyBtn.textContent = '清空';
      setTimeout(() => els.codeTextarea.focus(), 220);
    } else {
      els.codeSheetTitle.textContent = '查看 / 实时修改 HTML 源码';
      els.codeTextarea.value = state.currentDoc ? state.currentDoc.content : '';
      els.codePrimaryBtn.textContent = '应用修改并刷新';
      els.codeCopyBtn.textContent = '复制全部源码';
    }
  }

  function openItemMenu(docId) {
    const doc = state.vaultItems.find((x) => x.id === docId);
    if (!doc) return;
    state.activeMenuDocId = docId;
    closeAllSheets();
    els.itemMenuTitle.textContent = doc.title;
    els.menuPinBtn.querySelector('span').textContent = doc.pinned ? '取消置顶' : '置顶到最前';
    els.sheetBackdrop.classList.add('open');
    els.itemMenuSheet.classList.add('open');
  }

  function downloadHtmlDoc(doc) {
    if (!doc) return;
    const blob = new Blob([doc.content], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = /\.html?$/i.test(doc.fileName || '') ? doc.fileName : `${doc.title || 'page'}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('已导出 HTML 文件');
  }

  async function shareDocAsDirectLink(doc) {
    if (!doc) return;
    try {
      const hash = await encodeShareHash(doc.content, doc.viewportMode || 'auto');
      const baseUrl = window.location.href.split('#')[0].split('?')[0];
      const fullUrl = baseUrl + hash;

      if (fullUrl.length > 65000) {
        showToast('该 HTML 体积较大（含大图），建议直接转发原文件', 3000);
        return;
      }

      const copied = await copyToClipboard(fullUrl);
      if (navigator.share && ENV.isMobile && !ENV.isWeChat) {
        try {
          await navigator.share({ title: doc.title, url: fullUrl });
          return;
        } catch (e) {}
      }
      if (copied) {
        showToast('已复制微信直达链接！发给好友点开直接全屏看', 3000);
      } else {
        showToast('生成成功，请复制地址栏链接分享');
      }
    } catch (err) {
      showToast('压缩生成分享链接失败');
    }
  }

  // ==================== 13. EVENT BINDINGS ====================
  els.openFileBtn.addEventListener('click', () => {
    els.fileInput.value = '';
    els.fileInput.click();
  });

  els.fileInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleSelectedFile(file);
  });

  els.pasteCodeBtn.addEventListener('click', async () => {
    // Try instant 1-tap clipboard read if browser allows; otherwise smoothly open paste drawer
    if (navigator.clipboard && navigator.clipboard.readText) {
      try {
        const clip = await navigator.clipboard.readText();
        if (clip && /<(!doctype|html|head|body|div|style|script|svg)/i.test(clip)) {
          await ingestHtmlContent(clip, '剪贴板代码.html', 'paste');
          return;
        }
      } catch (e) {}
    }
    openCodeSheet('paste');
  });

  els.guideBtn.addEventListener('click', () => {
    closeAllSheets();
    els.sheetBackdrop.classList.add('open');
    els.guideSheet.classList.add('open');
  });

  els.wxTipClose.addEventListener('click', () => {
    els.wxTipCard.classList.add('hidden');
    try { localStorage.setItem('silky_hide_wxtip', '1'); } catch (e) {}
  });

  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value || '';
    refreshVaultList();
  });

  // Vault list delegation
  els.vaultList.addEventListener('click', (e) => {
    const moreBtn = e.target.closest('[data-more-id]');
    if (moreBtn) {
      e.stopPropagation();
      openItemMenu(moreBtn.dataset.moreId);
      return;
    }
    const card = e.target.closest('[data-doc-id]');
    if (card) {
      const doc = state.vaultItems.find((x) => x.id === card.dataset.docId);
      if (doc) {
        doc.updatedAt = Date.now();
        Vault.save(doc).then(refreshVaultList);
        openDocument(doc);
      }
    }
  });

  // Demo list delegation
  els.demoList.addEventListener('click', (e) => {
    const card = e.target.closest('[data-demo-id]');
    if (!card) return;
    const demo = (window.SILKY_DEMOS || []).find((d) => d.id === card.dataset.demoId);
    if (!demo) return;
    openDocument({
      id: demo.id,
      title: demo.title,
      fileName: `${demo.title}.html`,
      content: demo.content,
      viewportMode: demo.viewportMode || 'auto',
      isDemo: true
    }, {
      hudMessage: demo.viewportMode === 'desktop'
        ? '电脑宽屏 1280px 等比自适应中 · 点右下角可切换'
        : '60fps 满血渲染中 · 右下角悬浮球可拖拽或调出菜单'
    });
  });

  // Viewer Quick Controls
  els.vpBtns.forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!state.currentDoc) return;
      const nextVp = btn.dataset.vp;
      state.currentDoc.viewportMode = nextVp;
      if (!state.currentDoc.isDemo && !state.currentDoc.isShared) {
        await Vault.save(state.currentDoc);
        refreshVaultList();
      }
      renderIframeContent(state.currentDoc);
      OrbController.closeMenu();
      showViewerHud(`已切换为：${VIEWPORT_LABELS[nextVp]}`);
    });
  });

  els.actReload.addEventListener('click', () => {
    if (!state.currentDoc) return;
    OrbController.closeMenu();
    els.viewerIframe.srcdoc = '';
    requestAnimationFrame(() => {
      renderIframeContent(state.currentDoc);
      showViewerHud('已重新加载页面');
    });
  });

  els.actShare.addEventListener('click', () => {
    OrbController.closeMenu();
    shareDocAsDirectLink(state.currentDoc);
  });

  els.actSource.addEventListener('click', () => {
    OrbController.closeMenu();
    openCodeSheet('source');
  });

  els.actDark.addEventListener('click', () => {
    state.darkFilter = !state.darkFilter;
    els.viewerStage.classList.toggle('dark-filter', state.darkFilter);
    els.actDark.classList.toggle('active-toggle', state.darkFilter);
    OrbController.closeMenu();
    showViewerHud(state.darkFilter ? '已开启智能夜间反色滤镜' : '已恢复原网页配色');
  });

  els.actDownload.addEventListener('click', () => {
    OrbController.closeMenu();
    downloadHtmlDoc(state.currentDoc);
  });

  els.actSaveVault.addEventListener('click', async () => {
    if (!state.currentDoc) return;
    OrbController.closeMenu();
    await ingestHtmlContent(state.currentDoc.content, state.currentDoc.fileName || `${state.currentDoc.title}.html`, 'save');
    showToast('已存入本地书架，以后一点秒开');
  });

  els.orbHomeBtn.addEventListener('click', () => {
    closeViewer(false);
  });

  // Sheet controls
  els.sheetBackdrop.addEventListener('click', closeAllSheets);
  els.codeCloseBtn.addEventListener('click', closeAllSheets);
  els.itemMenuClose.addEventListener('click', closeAllSheets);
  els.guideCloseBtn.addEventListener('click', closeAllSheets);

  els.codePrimaryBtn.addEventListener('click', async () => {
    const val = els.codeTextarea.value;
    if (!val || !val.trim()) {
      showToast('请先输入或粘贴 HTML 内容');
      return;
    }
    closeAllSheets();
    if (codeSheetMode === 'paste') {
      await ingestHtmlContent(val, '粘贴页面.html', 'paste');
    } else if (state.currentDoc) {
      state.currentDoc.content = val;
      state.currentDoc.size = new Blob([val]).size;
      state.currentDoc.updatedAt = Date.now();
      if (!state.currentDoc.isDemo && !state.currentDoc.isShared) {
        await Vault.save(state.currentDoc);
        refreshVaultList();
      }
      renderIframeContent(state.currentDoc);
      showViewerHud('已应用源码修改');
    }
  });

  els.codeCopyBtn.addEventListener('click', async () => {
    if (codeSheetMode === 'paste') {
      els.codeTextarea.value = '';
      els.codeTextarea.focus();
    } else {
      const ok = await copyToClipboard(els.codeTextarea.value);
      showToast(ok ? '源码已复制到剪贴板' : '复制失败，请手动全选复制');
    }
  });

  // Item menu actions
  els.menuPinBtn.addEventListener('click', async () => {
    const doc = state.vaultItems.find((x) => x.id === state.activeMenuDocId);
    closeAllSheets();
    if (!doc) return;
    doc.pinned = !doc.pinned;
    await Vault.save(doc);
    await refreshVaultList();
    showToast(doc.pinned ? '已置顶' : '已取消置顶');
  });

  els.menuRenameBtn.addEventListener('click', async () => {
    const doc = state.vaultItems.find((x) => x.id === state.activeMenuDocId);
    closeAllSheets();
    if (!doc) return;
    const next = window.prompt('修改显示名称：', doc.title);
    if (next && next.trim()) {
      doc.title = next.trim();
      doc.customTitle = true;
      await Vault.save(doc);
      await refreshVaultList();
      showToast('已重命名');
    }
  });

  els.menuShareBtn.addEventListener('click', () => {
    const doc = state.vaultItems.find((x) => x.id === state.activeMenuDocId);
    closeAllSheets();
    if (doc) shareDocAsDirectLink(doc);
  });

  els.menuDownloadBtn.addEventListener('click', () => {
    const doc = state.vaultItems.find((x) => x.id === state.activeMenuDocId);
    closeAllSheets();
    if (doc) downloadHtmlDoc(doc);
  });

  els.menuDeleteBtn.addEventListener('click', async () => {
    const doc = state.vaultItems.find((x) => x.id === state.activeMenuDocId);
    closeAllSheets();
    if (!doc) return;
    await Vault.remove(doc.id);
    await refreshVaultList();
    showToast('已从本地移除');
  });

  // Global Drag & Drop for Desktop WeChat / Browser
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
      dragDepth++;
      els.dropOverlay.classList.add('active');
    }
  });
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) els.dropOverlay.classList.remove('active');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.classList.remove('active');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleSelectedFile(file);
  });

  // ==================== 14. INITIALIZATION & INSTANT DIRECT-HASH BOOT ====================
  async function boot() {
    configurePlatformAdapters();
    renderDemoCards();
    await refreshVaultList();

    // 1. Check if launched via #v= / #b= Direct Share Link (0-step WeChat tap-to-view!)
    const hash = window.location.hash;
    if (hash.startsWith('#v=') || hash.startsWith('#b=')) {
      try {
        const decoded = await decodeShareHash(hash);
        if (decoded && decoded.html) {
          const title = extractHtmlTitle(decoded.html, '分享页面');
          openDocument({
            id: 'shared_' + Date.now(),
            title,
            fileName: `${title}.html`,
            content: decoded.html,
            viewportMode: decoded.viewportMode || detectPreferredViewport(decoded.html),
            isShared: true
          }, {
            fromDirectHash: true,
            hudMessage: '点击右下角悬浮球可切换视口或存入书架'
          });
        }
      } catch (err) {
        document.documentElement.classList.remove('direct-view-boot');
        showToast(err.message || '分享链接解析失败');
      }
    } else {
      // 2. Check Android PWA Share Target inbox
      const sharedItem = await Vault.consumeInbox();
      if (sharedItem) {
        if (sharedItem.buffer) {
          const html = decodeHtmlBuffer(sharedItem.buffer);
          await ingestHtmlContent(html, sharedItem.fileName || '微信分享.html', 'file');
        } else if (sharedItem.text) {
          await ingestHtmlContent(sharedItem.text, (sharedItem.title || '分享内容') + '.html', 'paste');
        }
      }
    }

    // Register Service Worker for instant offline launch
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  boot();
})();
