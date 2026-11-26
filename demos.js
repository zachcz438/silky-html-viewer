window.SILKY_DEMOS = [
  {
    id: 'demo-particles',
    title: '极光流体触控画布 (60fps 交互实测)',
    subtitle: '手指滑动屏幕，体验微信内置满血 Canvas 物理帧率',
    badge: '交互动效',
    accent: '#07C160',
    viewportMode: 'auto',
    content: `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<title>极光流体触控画布</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; -webkit-user-select: none; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #070B14; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; color: #fff; }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  .hud {
    position: fixed; top: max(16px, env(safe-area-inset-top)); left: 16px; right: 16px;
    display: flex; justify-content: space-between; align-items: center; pointer-events: none;
  }
  .pill {
    pointer-events: auto;
    background: rgba(255,255,255,0.09); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
    border: 1px solid rgba(255,255,255,0.14); border-radius: 999px;
    padding: 8px 14px; font-size: 13px; color: rgba(255,255,255,0.9);
    display: flex; align-items: center; gap: 8px;
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #10B981; box-shadow: 0 0 10px #10B981; }
  .btn {
    cursor: pointer; border: none; color: #fff; font-weight: 600;
    transition: transform 0.15s ease, background 0.2s;
  }
  .btn:active { transform: scale(0.93); background: rgba(255,255,255,0.2); }
  .hint {
    position: fixed; bottom: max(32px, env(safe-area-inset-bottom)); left: 50%;
    transform: translateX(-50%); font-size: 13px; color: rgba(255,255,255,0.55);
    pointer-events: none; white-space: nowrap; letter-spacing: 0.5px;
  }
</style>
</head>
<body>
<canvas id="c"></canvas>
<div class="hud">
  <div class="pill"><span class="dot"></span><span id="fps">60 FPS</span> · 粒子引力场</div>
  <button class="pill btn" id="modeBtn">切换配色</button>
</div>
<div class="hint">单指滑动牵引星云 · 点击屏幕释放引力波</div>
<script>
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
const palettes = [
  ['#10B981', '#06B6D4', '#3B82F6', '#8B5CF6'],
  ['#F43F5E', '#FB923C', '#FACC15', '#EC4899'],
  ['#38BDF8', '#818CF8', '#C084FC', '#2DD4BF']
];
let pIdx = 0;
const pointer = { x: 0, y: 0, active: false, pulse: 0 };
const particles = [];

function resize() {
  w = window.innerWidth; h = window.innerHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!pointer.x) { pointer.x = w / 2; pointer.y = h / 2; }
}
window.addEventListener('resize', resize);
resize();

const count = Math.min(140, Math.floor((w * h) / 3600) + 65);
for (let i = 0; i < count; i++) {
  particles.push({
    x: Math.random() * w, y: Math.random() * h,
    vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6,
    r: Math.random() * 2.6 + 1.2, c: i % 4
  });
}

function onMove(x, y) { pointer.x = x; pointer.y = y; pointer.active = true; }
canvas.addEventListener('pointerdown', e => { onMove(e.clientX, e.clientY); pointer.pulse = 1; });
canvas.addEventListener('pointermove', e => onMove(e.clientX, e.clientY));
canvas.addEventListener('pointerup', () => { pointer.active = false; });
canvas.addEventListener('touchstart', e => { const t = e.touches[0]; if (t) { onMove(t.clientX, t.clientY); pointer.pulse = 1; } }, { passive: true });
canvas.addEventListener('touchmove', e => { const t = e.touches[0]; if (t) onMove(t.clientX, t.clientY); }, { passive: true });
canvas.addEventListener('touchend', () => { pointer.active = false; });

document.getElementById('modeBtn').addEventListener('click', () => {
  pIdx = (pIdx + 1) % palettes.length;
  pointer.pulse = 1.2;
});

let last = performance.now(), frames = 0, fpsTimer = 0;
const fpsEl = document.getElementById('fps');

function loop(now) {
  const dt = now - last; last = now;
  frames++; fpsTimer += dt;
  if (fpsTimer >= 500) {
    fpsEl.textContent = Math.round((frames * 1000) / fpsTimer) + ' FPS';
    frames = 0; fpsTimer = 0;
  }

  ctx.fillStyle = 'rgba(7, 11, 20, 0.18)';
  ctx.fillRect(0, 0, w, h);
  const cols = palettes[pIdx];

  if (pointer.pulse > 0.01) {
    ctx.beginPath();
    ctx.arc(pointer.x, pointer.y, (1.3 - pointer.pulse) * 180, 0, Math.PI * 2);
    ctx.strokeStyle = cols[0] + Math.floor(pointer.pulse * 99).toString(16).padStart(2, '0');
    ctx.lineWidth = 2;
    ctx.stroke();
    pointer.pulse *= 0.92;
  }

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const dx = pointer.x - p.x, dy = pointer.y - p.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (pointer.active && dist < 240) {
      const f = (240 - dist) / 240;
      p.vx += (dx / dist) * f * 0.55 - (dy / dist) * f * 0.22;
      p.vy += (dy / dist) * f * 0.55 + (dx / dist) * f * 0.22;
    } else if (pointer.pulse > 0.2 && dist < 260) {
      p.vx -= (dx / dist) * pointer.pulse * 2.4;
      p.vy -= (dy / dist) * pointer.pulse * 2.4;
    }
    p.vx *= 0.975; p.vy *= 0.975;
    p.x += p.vx; p.y += p.vy;
    if (p.x < 0) { p.x = 0; p.vx *= -1; }
    if (p.x > w) { p.x = w; p.vx *= -1; }
    if (p.y < 0) { p.y = 0; p.vy *= -1; }
    if (p.y > h) { p.y = h; p.vy *= -1; }

    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = cols[p.c];
    ctx.fill();

    for (let j = i + 1; j < particles.length; j++) {
      const q = particles[j];
      const d2 = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d2 < 6800) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.strokeStyle = cols[p.c] + '28';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</script>
</body>
</html>`
  },
  {
    id: 'demo-ai-card',
    title: 'AI 交互式研报卡片 (自适应排版)',
    subtitle: '模拟 Claude / DeepSeek 生成的可切换图表报告',
    badge: 'AI 卡片',
    accent: '#3B82F6',
    viewportMode: 'auto',
    content: `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>2026 智能硬件增长洞察</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif;
    background: #F4F6FA; color: #1E293B; line-height: 1.6; padding: 20px 16px 64px;
  }
  .wrap { max-width: 640px; margin: 0 auto; }
  .hero {
    background: linear-gradient(135deg, #1E3A8A 0%, #2563EB 60%, #0EA5E9 100%);
    color: #fff; border-radius: 22px; padding: 24px 22px;
    box-shadow: 0 14px 32px rgba(37, 99, 235, 0.22);
    margin-bottom: 16px;
  }
  .tag {
    display: inline-block; font-size: 12px; font-weight: 600;
    background: rgba(255,255,255,0.18); padding: 4px 10px; border-radius: 99px; margin-bottom: 10px;
  }
  .hero h1 { font-size: 22px; font-weight: 700; margin-bottom: 6px; }
  .hero p { font-size: 14px; opacity: 0.88; }
  .tabs {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
    background: #E2E8F0; padding: 5px; border-radius: 14px; margin-bottom: 16px;
  }
  .tab {
    border: none; background: transparent; padding: 9px 0; border-radius: 10px;
    font-size: 14px; font-weight: 600; color: #475569; cursor: pointer; transition: all 0.2s;
  }
  .tab.active { background: #fff; color: #0F172A; box-shadow: 0 2px 8px rgba(15,23,42,0.08); }
  .card {
    background: #fff; border-radius: 18px; padding: 20px; margin-bottom: 14px;
    box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04);
  }
  .kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 16px; }
  .kpi { background: #F8FAFC; border-radius: 14px; padding: 14px; border: 1px solid #EEF2F6; }
  .kpi-label { font-size: 12px; color: #64748B; }
  .kpi-val { font-size: 24px; font-weight: 800; color: #0F172A; margin: 4px 0 2px; }
  .kpi-up { font-size: 12px; font-weight: 600; color: #059669; }
  .bar-row { margin-bottom: 12px; }
  .bar-head { display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
  .bar-track { height: 10px; background: #F1F5F9; border-radius: 99px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 99px; background: linear-gradient(90deg, #3B82F6, #06B6D4); transition: width 0.55s cubic-bezier(0.22, 1, 0.36, 1); }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <span class="tag">AI 生成交互简报 · 零延迟渲染</span>
    <h1>智能穿戴终端季度速览</h1>
    <p>点击下方季度选项卡，实时切换各项核心指标与渠道占比动画。</p>
  </div>
  <div class="tabs">
    <button class="tab active" onclick="switchQ(0, this)">2026 Q1</button>
    <button class="tab" onclick="switchQ(1, this)">2026 Q2</button>
    <button class="tab" onclick="switchQ(2, this)">2026 Q3</button>
  </div>
  <div class="card">
    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">全球出货量</div>
        <div class="kpi-val" id="v1">4,280 万</div>
        <div class="kpi-up" id="u1">▲ 同比 +24.6%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">AI 眼镜渗透率</div>
        <div class="kpi-val" id="v2">18.4%</div>
        <div class="kpi-up" id="u2">▲ 环比 +5.2%</div>
      </div>
    </div>
    <div id="bars"></div>
  </div>
  <div class="card">
    <h3 style="font-size:15px;margin-bottom:8px;">核心洞察结论</h3>
    <p id="note" style="font-size:14px;color:#475569;"></p>
  </div>
</div>
<script>
const data = [
  {
    v1: '4,280 万', u1: '▲ 同比 +24.6%', v2: '18.4%', u2: '▲ 环比 +5.2%',
    bars: [['轻量音频眼镜', 76], ['智能健康指环', 58], ['运动腕表终端', 84]],
    note: 'Q1 春节换机潮带动轻量级 AI 语音交互设备快速破圈，端侧离线唤醒功耗下降 31%。'
  },
  {
    v1: '5,190 万', u1: '▲ 同比 +31.2%', v2: '26.9%', u2: '▲ 环比 +8.5%',
    bars: [['轻量音频眼镜', 88], ['智能健康指环', 69], ['运动腕表终端', 79]],
    note: 'Q2 多模态实时翻译与第一视角拍摄成为出境游标配，线上直营复购率创历史新高。'
  },
  {
    v1: '6,050 万', u1: '▲ 同比 +38.9%', v2: '34.2%', u2: '▲ 环比 +7.3%',
    bars: [['轻量音频眼镜', 94], ['智能健康指环', 77], ['运动腕表终端', 86]],
    note: 'Q3 全彩光波导模组良率突破 85%，主力价格带下探至主流消费区间，市场进入爆发期。'
  }
];
function switchQ(idx, btn) {
  document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const d = data[idx];
  document.getElementById('v1').textContent = d.v1;
  document.getElementById('u1').textContent = d.u1;
  document.getElementById('v2').textContent = d.v2;
  document.getElementById('u2').textContent = d.u2;
  document.getElementById('note').textContent = d.note;
  document.getElementById('bars').innerHTML = d.bars.map(([name, pct]) => \`
    <div class="bar-row">
      <div class="bar-head"><span>\${name}</span><span>\${pct}%</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:\${pct}%"></div></div>
    </div>
  \`).join('');
}
switchQ(0);
</script>
</body>
</html>`
  },
  {
    id: 'demo-desktop-wide',
    title: '1280px 电脑宽屏大屏看板 (等比缩放实测)',
    subtitle: '专为测试「电脑宽屏模式」设计，手机上看宽屏表格/PPT不挤变形',
    badge: '宽屏缩放',
    accent: '#8B5CF6',
    viewportMode: 'desktop',
    content: `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>企业全域经营宽屏大盘 (1280px 桌面排版)</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    min-width: 1220px; background: #0B1120; color: #F8FAFC;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
    padding: 32px 40px 56px;
  }
  .top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 28px; border-bottom: 1px solid #1E293B; padding-bottom: 20px; }
  .title { font-size: 28px; font-weight: 800; letter-spacing: 0.5px; }
  .sub { color: #94A3B8; font-size: 14px; margin-top: 4px; }
  .badge { background: rgba(139, 92, 246, 0.2); border: 1px solid rgba(139, 92, 246, 0.45); color: #C4B5FD; padding: 8px 16px; border-radius: 99px; font-size: 14px; font-weight: 600; }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; margin-bottom: 24px; }
  .panel { background: #111827; border: 1px solid #1F2937; border-radius: 18px; padding: 22px; }
  .metric-name { color: #94A3B8; font-size: 14px; }
  .metric-num { font-size: 34px; font-weight: 800; margin: 10px 0 6px; color: #F9FAFB; }
  .metric-delta { font-size: 13px; color: #34D399; font-weight: 600; }
  .main-grid { display: grid; grid-template-columns: 7fr 5fr; gap: 20px; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; font-size: 14px; }
  th { text-align: left; color: #94A3B8; padding: 12px 10px; border-bottom: 1px solid #1F2937; }
  td { padding: 14px 10px; border-bottom: 1px solid rgba(31,41,55,0.6); }
  .status { display: inline-block; padding: 3px 10px; border-radius: 99px; font-size: 12px; background: rgba(16,185,129,0.16); color: #34D399; }
</style>
</head>
<body>
  <div class="top">
    <div>
      <div class="title">全域实时经营指挥舱 · 桌面 1280px 原生布局</div>
      <div class="sub">提示：点击右下角灵动悬浮球，对比「电脑宽屏」与「手机自适应」的视口切换效果</div>
    </div>
    <div class="badge">Desktop 1280px 等比自适应渲染中</div>
  </div>
  <div class="grid-4">
    <div class="panel"><div class="metric-name">今日实时 GMV</div><div class="metric-num">¥ 8,492,100</div><div class="metric-delta">▲ +19.4% 较昨日同期</div></div>
    <div class="panel"><div class="metric-name">并发在线会话</div><div class="metric-num">142,890</div><div class="metric-delta">▲ 峰值负载 42% · 极速健康</div></div>
    <div class="panel"><div class="metric-name">全渠道转化率</div><div class="metric-num">6.84%</div><div class="metric-delta">▲ +0.92% AI 导购贡献</div></div>
    <div class="panel"><div class="metric-name">履约准时达成率</div><div class="metric-num">99.62%</div><div class="metric-delta">▲ 华东/华南仓零积压</div></div>
  </div>
  <div class="main-grid">
    <div class="panel">
      <h3 style="font-size:18px;">各大区实时营收明细（固定多列宽表格不折行）</h3>
      <table>
        <thead><tr><th>区域中心</th><th>负责人</th><th>当日达成额</th><th>目标完成度</th><th>系统状态</th></tr></thead>
        <tbody>
          <tr><td>华东数字创新大区</td><td>林知夏</td><td>¥ 3,280,500</td><td>114.2%</td><td><span class="status">超额领跑</span></td></tr>
          <tr><td>华南跨境电商大区</td><td>周明轩</td><td>¥ 2,610,800</td><td>106.8%</td><td><span class="status">稳健增长</span></td></tr>
          <tr><td>华北政企服务大区</td><td>陈思远</td><td>¥ 1,590,200</td><td>98.5%</td><td><span class="status">正常推进</span></td></tr>
          <tr><td>西南新零售生态区</td><td>苏清禾</td><td>¥ 1,010,600</td><td>102.1%</td><td><span class="status">稳健增长</span></td></tr>
        </tbody>
      </table>
    </div>
    <div class="panel">
      <h3 style="font-size:18px;margin-bottom:14px;">24 小时流量趋势曲线</h3>
      <svg viewBox="0 0 460 220" width="100%" height="220">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.48"/>
            <stop offset="100%" stop-color="#8B5CF6" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        <path d="M10,180 C60,165 95,110 145,120 C195,130 230,65 285,72 C340,79 385,28 450,24 L450,205 L10,205 Z" fill="url(#g)"/>
        <path d="M10,180 C60,165 95,110 145,120 C195,130 230,65 285,72 C340,79 385,28 450,24" fill="none" stroke="#A78BFA" stroke-width="4" stroke-linecap="round"/>
        <circle cx="450" cy="24" r="6" fill="#C4B5FD"/>
      </svg>
    </div>
  </div>
</body>
</html>`
  }
];
