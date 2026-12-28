"use strict";
window.COVER_FALLBACK = "data:image/svg+xml;utf8," + encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260">
<rect width="400" height="260" fill="#ECECEA"/>
<g fill="none" stroke="#17191C" stroke-linecap="round">
<path d="M-10 150 C 90 90, 170 190, 260 120 S 370 100, 410 130" stroke-width="2" opacity=".55"/>
<path d="M-10 170 C 100 115, 190 205, 285 140 S 380 120, 410 145" stroke-width="1.4" opacity=".3"/>
<path d="M-10 132 C 80 78, 150 172, 235 104 S 360 84, 410 112" stroke-width="1.2" opacity=".22"/>
</g>
<g fill="#17191C"><circle cx="52" cy="140" r="4"/><circle cx="200" cy="150" r="3" opacity=".6"/><circle cx="348" cy="122" r="4"/></g>
</svg>`);
const COVER_ERR = `onerror="this.onerror=null;this.src=window.COVER_FALLBACK"`;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtNum = (n) => Number(n || 0).toLocaleString("ko-KR");
function fmtSize(b) {
  b = Number(b || 0);
  if (!b) return "-";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return b.toFixed(b >= 100 ? 0 : 1) + " " + u[i];
}
function toast(msg, ms = 3200) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._h);
  toast._h = setTimeout(() => { t.hidden = true; }, ms);
}
async function api(path, opts) {
  const r = await fetch(path, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `요청 실패 (${r.status})`);
  return data;
}

/* ================= 보관소(내 아카이브) ================= */
const ARCH_KEY = "thread_archive_v1";
function loadArchive() {
  try { return JSON.parse(localStorage.getItem(ARCH_KEY)) || { files: [] }; }
  catch { return { files: [] }; }
}
function saveArchive(a) {
  localStorage.setItem(ARCH_KEY, JSON.stringify(a));
  updateCounts();
}
function archiveMatch(doc) {
  const files = loadArchive().files;
  if (!files.length || !doc) return null;
  const idHit = doc.id && files.find((f) => f.path.toLowerCase().includes(doc.id.toLowerCase()));
  if (idHit) return idHit;
  const words = String(doc.title || "").toLowerCase().split(/[^a-z0-9가-힣]+/i)
    .filter((w) => w.length >= 4).slice(0, 6);
  if (!words.length) return null;
  return files.find((f) => {
    const p = f.path.toLowerCase();
    return words.filter((w) => p.includes(w)).length >= Math.min(2, words.length);
  }) || null;
}

/* ================= 대기열 ================= */
const QUEUE_KEY = "thread_queue_v1";
const QBIT_KEY = "thread_qbit_v1";
function loadQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch { return []; }
}
function saveQueue(q) { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); updateCounts(); renderQueue(); }
function loadQbitCfg() {
  try { return JSON.parse(localStorage.getItem(QBIT_KEY)) || { host: "127.0.0.1", port: 8080, username: "", password: "" }; }
  catch { return { host: "127.0.0.1", port: 8080, username: "", password: "" }; }
}
function updateCounts() {
  $("#navArchiveCount").textContent = fmtNum(loadArchive().files.length);
  $("#navQueueCount").textContent = fmtNum(loadQueue().length);
}

/* ================= 배경: 선으로 이어지는 네트워크 ================= */
(() => {
  const cv = $("#net"), ctx = cv.getContext("2d");
  let W, H, nodes = [], pulses = [], mouse = { x: -999, y: -999 };
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    W = innerWidth; H = innerHeight;
    cv.width = W * DPR; cv.height = H * DPR;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const n = Math.min(85, Math.max(34, Math.round(W * H / 22000)));
    nodes = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      vx: (Math.random() - .5) * .14, vy: (Math.random() - .5) * .14,
      r: Math.random() * .9 + .9,
      ph: Math.random() * 6.28,
    }));
    pulses = Array.from({ length: 7 }, () => spawnPulse());
  }
  function links() {
    const out = [];
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j], dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
      if (d < 135) out.push([a, b, d]);
    }
    return out;
  }
  function spawnPulse() {
    const ls = links();
    if (!ls.length) return null;
    const [a, b] = ls[Math.floor(Math.random() * ls.length)];
    return { a, b, t: 0, s: .0009 + Math.random() * .0016 };
  }
  let frame = 0;
  function curvePoint(a, b, t) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    const wob = Math.sin(frame * .008 + a.ph + b.ph) * Math.min(7, d * .06);
    const nx = -dy / d, ny = dx / d;
    const cx = (a.x + b.x) / 2 + nx * wob, cy = (a.y + b.y) / 2 + ny * wob;
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * cx + t * t * b.x, y: u * u * a.y + 2 * u * t * cy + t * t * b.y, cx, cy };
  }
  function tick() {
    frame++;
    ctx.clearRect(0, 0, W, H);
    for (const p of nodes) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 12) { p.x = 12; p.vx = Math.abs(p.vx); }
      if (p.x > W - 12) { p.x = W - 12; p.vx = -Math.abs(p.vx); }
      if (p.y < 12) { p.y = 12; p.vy = Math.abs(p.vy); }
      if (p.y > H - 12) { p.y = H - 12; p.vy = -Math.abs(p.vy); }
    }
    for (const [a, b, d] of links()) {
      const fade = 1 - d / 135;
      ctx.strokeStyle = `rgba(23,25,28,${fade * fade * .22})`;
      ctx.lineWidth = 1;
      const c = curvePoint(a, b, .5);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(c.cx, c.cy, b.x, b.y); ctx.stroke();
    }
    // 마우스와 선 잇기
    for (const p of nodes) {
      const d = Math.hypot(p.x - mouse.x, p.y - mouse.y);
      if (d < 190) {
        const fade = 1 - d / 190;
        ctx.strokeStyle = `rgba(23,25,28,${fade * fade * .3})`;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
      }
    }
    for (let p of nodes) {
      ctx.fillStyle = "rgba(23,25,28,.30)";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
    }
    pulses = pulses.map((pu) => {
      if (!pu) return spawnPulse();
      pu.t += pu.s;
      if (pu.t >= 1) return spawnPulse();
      const pt = curvePoint(pu.a, pu.b, pu.t);
      const fade = Math.sin(Math.PI * Math.min(1, pu.t));
      ctx.fillStyle = `rgba(23,25,28,${.08 + fade * .5})`;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, 1.6, 0, 6.2832); ctx.fill();
      return pu;
    });
    requestAnimationFrame(tick);
  }
  addEventListener("resize", resize);
  addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
  addEventListener("pointerleave", () => { mouse.x = -999; });
  resize(); tick();
})();

/* ================= 뷰 전환 ================= */
const state = { query: "", type: "all", sort: "relevance", discoverCache: null };
function showView(name) {
  for (const v of ["home", "results", "archive", "queue"]) {
    $("#view-" + v).hidden = v !== name;
  }
  $$(".topnav button").forEach((b) => b.classList.toggle("active", b.dataset.view === name || (name === "results" && b.dataset.view === "home")));
  $("#net").style.opacity = name === "home" ? ".55" : ".3";
  scrollTo({ top: 0 });
  if (name === "archive") renderArchive();
  if (name === "queue") renderQueue();
}
$$("[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));

/* ================= 홈 검색 ================= */
const homeInput = $("#homeQuery");
homeInput.addEventListener("input", () => { $("#homeClear").hidden = !homeInput.value; });
$("#homeClear").addEventListener("click", () => { homeInput.value = ""; $("#homeClear").hidden = true; homeInput.focus(); });
$("#homeSearch").addEventListener("submit", (e) => { e.preventDefault(); startSearch(homeInput.value); });

/* 꿈틀거리는 실 검색줄 — 포커스/타이핑에 출렁임 */
(() => {
  const path = $("#threadPath"), echo = $("#threadEcho");
  if (!path || !echo) return;
  const W = 640, C = 22;
  let phase = 0, amp = 3, target = 3, speed = .018;
  homeInput.addEventListener("focus", () => { target = 7; });
  homeInput.addEventListener("blur", () => { target = 3; });
  homeInput.addEventListener("input", () => { amp = Math.min(15, amp + 5); speed = .05; });
  homeInput.addEventListener("pointerenter", () => { target = Math.max(target, 5); });
  function wave(phaseOff, scale) {
    let d = "";
    for (let x = 0; x <= W; x += 10) {
      const env = Math.sin(Math.PI * x / W);
      const y = C + Math.sin(x * .028 + phase + phaseOff) * amp * scale * (0.25 + 0.75 * env)
                   + Math.sin(x * .011 - phase * .6) * amp * .45 * env;
      d += (x === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1) + " ";
    }
    return d;
  }
  (function tick() {
    phase += speed;
    speed += (.018 - speed) * .02;
    amp += (target - amp) * .055;
    path.setAttribute("d", wave(0, 1));
    echo.setAttribute("d", wave(.9, .55));
    requestAnimationFrame(tick);
  })();
})();

function startSearch(q) {
  q = (q || "").trim();
  if (!q) { homeInput.focus(); toast("검색어를 입력하세요"); return; }
  state.query = q;
  $("#resultQuery").value = q;
  showView("results");
  doSearch();
}

/* ================= 결과 ================= */
const TYPE_LABEL = { movies: "영화", software: "소프트웨어", texts: "책·문서", audio: "오디오", image: "이미지", collection: "컬렉션", other: "자료" };
function trustLabel(t) { return t >= 75 ? "활발한 자료" : t >= 55 ? "보통의 자료" : "이용자 적은 자료"; }

async function doSearch() {
  const list = $("#resultList"), meta = $("#resultMeta");
  $("#resultEmpty").hidden = true;
  meta.textContent = `‘${state.query}’ 선을 따라 탐색 중…`;
  list.innerHTML = `<div class="skeleton-row" style="grid-template-columns:1fr"><span style="height:104px"></span><span style="height:104px"></span><span style="height:104px"></span></div>`;
  const t0 = performance.now();
  try {
    const qs = new URLSearchParams({ q: state.query, type: state.type, sort: state.sort });
    const data = await api("/api/search?" + qs);
    const secs = ((performance.now() - t0) / 1000).toFixed(2);
    meta.textContent = `${fmtNum(data.count)}개 자료 · ${secs}초 · Internet Archive`;
    if (!data.docs.length) { list.innerHTML = ""; $("#resultEmpty").hidden = false; return; }
    list.innerHTML = data.docs.map((d, i) => {
      const hit = archiveMatch(d);
      return `<article class="result-item" style="animation-delay:${(i * 45)}ms">
        <div class="result-thumb"><img loading="lazy" src="${esc(d.cover)}" alt="" ${COVER_ERR}></div>
        <div class="result-body">
          <div class="result-src">archive.org <span class="type-tag">${esc(TYPE_LABEL[d.mediatype] || d.mediatype || "자료")}</span></div>
          <h3 class="result-title" data-open="${esc(d.id)}" tabindex="0">${esc(d.title)}</h3>
          <div class="result-meta-line">
            ${d.year ? `<span>${esc(d.year)}년</span><i></i>` : ""}
            <span>다운로드 ${fmtNum(d.downloads)}회</span>
            ${d.date ? `<i></i><span>${esc(d.date)}</span>` : ""}
          </div>
          <div class="trust"><span>신뢰도 ${d.trust}</span><span class="trust-bar"><b style="width:${d.trust}%"></b></span><span>${trustLabel(d.trust)}</span></div>
          ${hit ? `<span class="have-badge">내 아카이브에 있음 · ${esc(hit.name)}</span>` : ""}
          <div class="result-actions">
            <button class="btn btn-line btn-sm" data-open="${esc(d.id)}" type="button">상세 보기</button>
            <button class="btn btn-ghost btn-sm" data-queue="${esc(d.id)}" type="button">대기열에 담기</button>
          </div>
        </div>
      </article>`;
    }).join("");
  } catch (e) {
    meta.textContent = "";
    list.innerHTML = `<div class="empty-note">검색 중 오류가 발생했습니다: ${esc(e.message)}</div>`;
  }
}
$("#resultSearch").addEventListener("submit", (e) => {
  e.preventDefault();
  state.query = $("#resultQuery").value.trim();
  if (state.query) doSearch();
});
$$(".filter-row [data-type]").forEach((b) => b.addEventListener("click", () => {
  $$(".filter-row [data-type]").forEach((x) => x.classList.toggle("active", x === b));
  state.type = b.dataset.type;
  if (state.query) doSearch();
}));
$("#sortSelect").addEventListener("change", (e) => { state.sort = e.target.value; if (state.query) doSearch(); });

/* ================= 상세 드로어 ================= */
const drawer = $("#drawer"), scrim = $("#scrim");
let currentDetail = null;
function closeDrawer() { drawer.hidden = true; scrim.hidden = true; }
$("#drawerClose").addEventListener("click", closeDrawer);
scrim.addEventListener("click", closeDrawer);
addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });

async function openDetail(id, seedDoc) {
  drawer.hidden = false; scrim.hidden = false;
  const body = $("#drawerBody");
  body.innerHTML = `<p class="file-loading">선 따라 자료 정보를 가져오는 중…</p>`;
  let item = seedDoc || { id, title: id, cover: `https://archive.org/services/img/${id}` };
  let magnetInfo = null;
  try {
    const [it, mg] = await Promise.allSettled([
      api("/api/item?id=" + encodeURIComponent(id)),
      api("/api/magnet-for?id=" + encodeURIComponent(id)),
    ]);
    if (it.status === "fulfilled") item = it.value;
    if (mg.status === "fulfilled") magnetInfo = mg.value;
  } catch (e) {
    body.innerHTML = `<p class="empty-note">상세를 불러오지 못했습니다: ${esc(e.message)}</p>`;
    return;
  }
  currentDetail = { item, magnetInfo };
  const hit = archiveMatch(item);
  const torrentUrl = item.torrent || `https://archive.org/download/${id}/${id}_archive.torrent`;
  body.innerHTML = `
    <img class="d-cover" src="${esc(item.cover || `https://archive.org/services/img/${id}`)}" alt="" ${COVER_ERR}>
    <h2 class="d-title">${esc(item.title)}</h2>
    <p class="d-sub">${esc(TYPE_LABEL[item.mediatype] || item.mediatype || "")} · archive.org/${esc(id)}</p>
    ${item.description ? `<p class="d-desc">${esc(item.description)}</p>` : ""}
    ${hit ? `<span class="have-badge">내 아카이브에 이미 있음 · ${esc(hit.name)}</span>` : ""}
    <div class="d-actions">
      <a class="btn btn-primary" href="${esc(torrentUrl)}" download>토렌트 파일 받기</a>
      ${magnetInfo ? `<button class="btn btn-line" id="dSendQbit" type="button">qBittorrent로 바로 전송</button>
      <button class="btn btn-ghost" id="dCopyMagnet" type="button">magnet 복사</button>` : ""}
      <button class="btn btn-ghost" id="dQueue" type="button">대기열에 담기</button>
    </div>
    <p class="d-note">전송하려면 대기열 화면에서 qBittorrent Web UI 연결을 먼저 테스트하세요. 연결이 없으면 토렌트 파일을 직접 받으시면 됩니다.</p>
    ${magnetInfo ? `<div class="hash-box">infohash <code>${esc(magnetInfo.hash)}</code><br>트래커 ${magnetInfo.trackers.length}개 연결됨</div>` : ""}
    <dl class="spec-list">
      ${item.year ? `<div><dt>연도</dt><dd>${esc(item.year)}</dd></div>` : ""}
      ${item.creator ? `<div><dt>만든이</dt><dd>${esc(item.creator)}</dd></div>` : ""}
      ${item.date ? `<div><dt>등록일</dt><dd>${esc(item.date)}</dd></div>` : ""}
      <div><dt>다운로드</dt><dd>${fmtNum(item.downloads)}회</dd></div>
      ${item.total_size ? `<div><dt>전체 크기</dt><dd>${fmtSize(item.total_size)}</dd></div>` : ""}
      ${item.file_count ? `<div><dt>파일</dt><dd>${fmtNum(item.file_count)}개</dd></div>` : ""}
    </dl>
    <section class="d-files">
      <h4>담긴 파일</h4>
      <div id="dFiles">${item.files?.length ? item.files.map((f) => `<div class="file-row"><span>${esc(f.name)}</span><span>${fmtSize(f.size)}</span></div>`).join("") : `<p class="file-loading">파일 목록 없음</p>`}</div>
    </section>`;
  if (magnetInfo) {
    $("#dCopyMagnet")?.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(magnetInfo.magnet); toast("magnet 링크가 복사되었습니다"); }
      catch { toast(magnetInfo.magnet, 6000); }
    });
    $("#dSendQbit")?.addEventListener("click", () => sendToQbit({ id, title: item.title, magnet: magnetInfo.magnet }));
  }
  $("#dQueue").addEventListener("click", () => {
    addToQueue({ id, title: item.title, cover: item.cover, torrent: torrentUrl, magnet: magnetInfo?.magnet || "" });
    toast("대기열에 담았습니다");
  });
}
document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-open]");
  if (open) { openDetail(open.dataset.open); return; }
  const q = e.target.closest("[data-queue]");
  if (q) {
    const id = q.dataset.queue;
    const card = q.closest(".result-item");
    const title = card?.querySelector(".result-title")?.textContent || id;
    addToQueue({ id, title, cover: `https://archive.org/services/img/${id}`, torrent: `https://archive.org/download/${id}/${id}_archive.torrent`, magnet: "" });
    toast("대기열에 담았습니다");
  }
});

/* ================= magnet 검사 ================= */
$("#magnetForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const uri = $("#magnetInput").value.trim();
  const box = $("#magnetResult");
  box.hidden = false;
  box.innerHTML = `<p class="file-loading">링크를 읽는 중…</p>`;
  try {
    const r = await api("/api/magnet?uri=" + encodeURIComponent(uri));
    box.innerHTML = `
      <div><strong>${esc(r.name || "이름 없는 자료")}</strong></div>
      <div>infohash <code>${esc(r.hash)}</code></div>
      <div>트래커 ${r.trackers.length}개</div>
      ${r.trackers.length ? `<ul class="tracker-list">${r.trackers.slice(0, 6).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
      <div class="result-actions">
        <button class="btn btn-line btn-sm" id="magnetQueue" type="button">대기열에 담기</button>
        <button class="btn btn-ghost btn-sm" id="magnetCopy" type="button">magnet 복사</button>
      </div>`;
    $("#magnetQueue").addEventListener("click", () => {
      addToQueue({ id: r.hash, title: r.name || "magnet 자료", torrent: "", magnet: uri });
      toast("대기열에 담았습니다");
    });
    $("#magnetCopy").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(uri); toast("복사되었습니다"); } catch { toast(uri, 6000); }
    });
  } catch (err) {
    box.innerHTML = `<div style="color:#17191C;font-weight:800;text-decoration:underline dashed;text-underline-offset:4px">${esc(err.message)}</div>`;
  }
});

/* ================= 디스커버 ================= */
async function loadDiscover() {
  try {
    const data = await api("/api/discover");
    state.discoverCache = data;
    const group = (title, desc, docs) => {
      if (!docs?.length) return "";
      const [feat, ...rest] = docs;
      const squiggle = `<svg class="disc-squiggle" viewBox="0 0 150 10" aria-hidden="true"><path d="M2 6 Q 11 1, 20 6 T 38 6 T 56 6 T 74 6 T 92 6 T 110 6 T 128 6 T 148 6"/></svg>`;
      return `<section class="disc-group">
        <div class="disc-group-head"><h3>${esc(title)}</h3><p class="disc-desc">${esc(desc)}</p></div>
        ${squiggle}
        <button class="disc-featured" type="button" data-open="${esc(feat.id)}">
          <img loading="lazy" src="${esc(feat.cover)}" alt="" ${COVER_ERR}>
          <div class="feat-body">
            <span class="feat-tag">이번 선</span>
            <div class="feat-title">${esc(feat.title)}</div>
            <p class="feat-desc">${esc(feat.description || "설명이 등록되지 않은 자료입니다. 클릭하면 파일 목록과 크기를 확인할 수 있습니다.")}</p>
            <div class="feat-meta">${feat.year ? `<span>${esc(feat.year)}년</span><i></i>` : ""}<span>다운로드 ${fmtNum(feat.downloads)}회</span><i></i><span>신뢰도 ${feat.trust}</span><span class="feat-go">자세히 보기 →</span></div>
          </div>
        </button>
        <div class="disc-grid">${rest.map((d) => `
          <button class="disc-card" type="button" data-open="${esc(d.id)}">
            <img loading="lazy" src="${esc(d.cover)}" alt="" ${COVER_ERR}>
            <div class="dc-meta"><div class="dc-title">${esc(d.title)}</div>
            ${d.description ? `<p class="dc-desc">${esc(d.description)}</p>` : ""}
            <div class="dc-sub">${esc(d.year || "")} · 다운로드 ${fmtNum(d.downloads)} · 신뢰도 ${d.trust}</div></div>
          </button>`).join("")}</div></section>`;
    };
    $("#discoverSections").innerHTML =
      group("지금 많이 받는 영화", "퍼블릭 도메인과 공개 단편을 포함한 영상 자료 — 클릭하면 파일 목록과 크기를 먼저 확인할 수 있습니다.", data.movies) +
      group("많이 받는 소프트웨어", "오래된 프로그램과 공개 소프트웨어 아카이브입니다.", data.software) +
      group("많이 읽는 책·문서", "고전 텍스트와 문헌 자료입니다.", data.texts) ||
      `<p class="empty-note">디스커버를 불러오지 못했습니다. 새로고침해 주세요.</p>`;
  } catch (e) {
    $("#discoverSections").innerHTML = `<p class="empty-note">디스커버 로드 실패: ${esc(e.message)} <button class="btn btn-ghost btn-sm" onclick="location.reload()">다시 시도</button></p>`;
  }
}

/* ================= 아카이브 스캔 ================= */
async function scanFiles(fileList) {
  const files = [...fileList].filter((f) => f.size > 0);
  if (!files.length) { toast("파일을 찾지 못했습니다"); return; }
  const records = files.slice(0, 8000).map((f) => ({
    name: f.name,
    path: f.webkitRelativePath || f.name,
    size: f.size,
  }));
  saveArchive({ savedAt: new Date().toISOString(), files: records });
  toast(`${fmtNum(records.length)}개 파일을 아카이브에 등록했습니다`);
  if (!$("#view-archive").hidden) renderArchive();
}
$("#folderInput").addEventListener("change", (e) => scanFiles(e.target.files));
const dz = $("#dropzone");
["dragover", "dragenter"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
dz.addEventListener("drop", async (e) => {
  const collected = [];
  async function walk(entry, path) {
    if (entry.isFile) {
      const f = await new Promise((res, rej) => entry.file(res, rej));
      Object.defineProperty(f, "webkitRelativePath", { value: path + f.name });
      collected.push(f);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const entries = await new Promise((res, rej) => reader.readEntries(res, rej));
      for (const c of entries) await walk(c, path + entry.name + "/");
    }
  }
  const items = [...(e.dataTransfer.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (items.length) { for (const it of items) await walk(it, ""); scanFiles(collected); }
  else scanFiles(e.dataTransfer.files);
});
function renderArchive() {
  const a = loadArchive();
  const wrap = $("#archiveList"), empty = $("#archiveEmpty");
  const stats = $("#archiveStats");
  if (!a.files.length) {
    stats.innerHTML = ""; wrap.innerHTML = ""; empty.hidden = false; $("#archiveTools").hidden = true;
    return;
  }
  empty.hidden = true; $("#archiveTools").hidden = false;
  const total = a.files.reduce((s, f) => s + (f.size || 0), 0);
  const exts = {};
  for (const f of a.files) {
    const ext = (f.name.split(".").pop() || "").toLowerCase();
    if (ext && ext.length <= 5) exts[ext] = (exts[ext] || 0) + 1;
  }
  const top = Object.entries(exts).sort((x, y) => y[1] - x[1]).slice(0, 3);
  stats.innerHTML =
    `<span class="stat-chip">파일 <em>${fmtNum(a.files.length)}</em>개</span>` +
    `<span class="stat-chip">총 <em>${fmtSize(total)}</em></span>` +
    (a.savedAt ? `<span class="stat-chip">등록 ${esc(a.savedAt.slice(0, 10))}</span>` : "") +
    top.map(([e2, c]) => `<span class="stat-chip">.${esc(e2)} <em>${fmtNum(c)}</em></span>`).join("");
  const q = ($("#archiveFilter").value || "").toLowerCase();
  const shown = q ? a.files.filter((f) => f.path.toLowerCase().includes(q)) : a.files;
  wrap.innerHTML = shown.slice(0, 300).map((f) =>
    `<li>${esc(f.path)}<small>${fmtSize(f.size)}</small></li>`).join("") +
    (shown.length > 300 ? `<li>… 외 ${fmtNum(shown.length - 300)}개</li>` : "");
}
$("#archiveFilter").addEventListener("input", renderArchive);
$("#archiveClear").addEventListener("click", () => {
  if (confirm("아카이브 기록을 모두 지울까요? 실제 파일은 삭제되지 않습니다.")) {
    saveArchive({ files: [] }); renderArchive(); toast("기록을 지웠습니다");
  }
});

/* ================= 큐 / qBittorrent ================= */
function addToQueue(item) {
  const q = loadQueue();
  if (q.some((x) => x.id === item.id && (item.magnet ? x.magnet === item.magnet : true))) {
    toast("이미 대기열에 있는 자료입니다"); return;
  }
  q.unshift({ ...item, addedAt: new Date().toISOString(), status: "대기 중" });
  saveQueue(q);
}
function renderQueue() {
  const q = loadQueue(), list = $("#queueList");
  $("#queueEmpty").hidden = q.length > 0;
  list.innerHTML = q.map((item, idx) => `
    <li class="queue-item">
      ${item.cover ? `<img class="q-thumb" src="${esc(item.cover)}" alt="" ${COVER_ERR}>` : ""}
      <div class="q-body">
        <div class="q-title">${esc(item.title)}</div>
        <div class="q-sub">${esc(item.status)}${item.magnet ? " · magnet" : " · .torrent"}</div>
      </div>
      <button class="btn btn-line btn-sm" data-send="${idx}" type="button">qBittorrent 전송</button>
      ${item.torrent ? `<a class="btn btn-ghost btn-sm" href="${esc(item.torrent)}" download style="text-decoration:none">.torrent</a>` : ""}
      <button class="q-remove" data-remove="${idx}" type="button" aria-label="제거">×</button>
    </li>`).join("");
  list.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => {
    const qq = loadQueue(); qq.splice(Number(b.dataset.remove), 1); saveQueue(qq);
  }));
  list.querySelectorAll("[data-send]").forEach((b) => b.addEventListener("click", () => {
    const item = loadQueue()[Number(b.dataset.send)];
    if (item) sendToQbit(item, Number(b.dataset.send));
  }));
}
async function sendToQbit(item, idx) {
  const cfg = loadQbitCfg();
  try {
    let magnet = item.magnet || "";
    if (!magnet && item.id) {
      const r = await api("/api/magnet-for?id=" + encodeURIComponent(item.id));
      magnet = r.magnet;
    }
    if (!magnet && !item.torrent) throw new Error("전송할 magnet/토렌트 정보가 없습니다.");
    const link = magnet || item.torrent;
    const data = await api("/api/qbit/add", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...cfg, magnet: link.startsWith("magnet:") ? link : undefined, url: link.startsWith("magnet:") ? undefined : link }),
    });
    if (!data.ok) throw new Error(data.detail || "qBittorrent가 추가를 거부했습니다.");
    toast("qBittorrent에 전송했습니다");
    if (typeof idx === "number") {
      const q = loadQueue();
      if (q[idx]) { q[idx].status = "전송 완료"; saveQueue(q); }
    }
  } catch (e) {
    toast(`전송 실패: ${e.message} — 대기열 화면에서 연결을 확인하세요`, 5000);
  }
}
const qbitForm = $("#qbitForm");
(() => {
  const c = loadQbitCfg();
  $("#qbHost").value = c.host; $("#qbPort").value = c.port;
  $("#qbUser").value = c.username || ""; $("#qbPass").value = c.password || "";
})();
qbitForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const cfg = {
    host: $("#qbHost").value.trim(), port: Number($("#qbPort").value || 8080),
    username: $("#qbUser").value.trim(), password: $("#qbPass").value,
  };
  localStorage.setItem(QBIT_KEY, JSON.stringify(cfg));
  const st = $("#qbitStatus");
  st.textContent = "연결 중…"; st.className = "status-text";
  try {
    const r = await api("/api/qbit/test", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg),
    });
    st.textContent = `연결됨 · qBittorrent ${esc(r.version || "")}`;
    st.className = "status-text ok";
    toast("qBittorrent에 연결되었습니다");
  } catch (err) {
    st.textContent = err.message;
    st.className = "status-text bad";
  }
});

/* ================= 시작 ================= */
updateCounts();
loadDiscover();
homeInput.focus({ preventScroll: true });
scrollTo(0, 0);
addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    const target = document.querySelector(".view:not([hidden]) input[type=\"search\"]");
    target?.focus();
  }
});
