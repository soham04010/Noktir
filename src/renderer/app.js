const tabsContainer = document.getElementById('tabs-container');
const omnibarForm = document.getElementById('omnibar-form');
const omnibarInput = document.getElementById('omnibar-input');
const omnibarLock = document.getElementById('omnibar-lock');
const modeChip = document.getElementById('mode-chip');
const btnVaultStar = document.getElementById('btn-vault-star');

const winMin = document.getElementById('win-min');
const winMax = document.getElementById('win-max');
const winClose = document.getElementById('win-close');

const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnHome = document.getElementById('btn-home');
const btnNewVault = document.getElementById('btn-new-vault');
const btnNewGhost = document.getElementById('btn-new-ghost');

const shieldBtn = document.getElementById('shield-btn');
const blockedBadge = document.getElementById('blocked-badge');
const shieldPopover = document.getElementById('shield-popover');
const shieldTotalLabel = document.getElementById('shield-total-label');
const blockedList = document.getElementById('blocked-list');

const btnOpenMenu = document.getElementById('btn-open-menu');
const menuPopover = document.getElementById('menu-popover');
const menuNewVault = document.getElementById('menu-new-vault');
const menuNewGhost = document.getElementById('menu-new-ghost');
const menuOpenGraph = document.getElementById('menu-open-graph');
const providerSelect = document.getElementById('provider-select');
const rankModeSelect = document.getElementById('rank-mode-select');
const btnClearVault = document.getElementById('btn-clear-vault');

const newtabPage = document.getElementById('newtab-page');
const newtabCenter = document.getElementById('newtab-center');
const ntpModeSubtitle = document.getElementById('ntp-mode-subtitle');
const ntpSearchForm = document.getElementById('ntp-search-form');
const vaultSearchInput = document.getElementById('vault-search-input');
const btnClearSearch = document.getElementById('btn-clear-search');
const speedDialSection = document.getElementById('speed-dial-section');
const recentVaultStrip = document.getElementById('recent-vault-strip');
const recentTiles = document.getElementById('recent-tiles');
const searchResultsSurface = document.getElementById('search-results-surface');

const resultsHeading = document.getElementById('results-heading');
const resultsList = document.getElementById('results-list');
const webResultsList = document.getElementById('web-results-list');
const webLatency = document.getElementById('web-latency');
const statDocs = document.getElementById('stat-docs');
const statBlocked = document.getElementById('stat-blocked');
const statLatency = document.getElementById('stat-latency');
const searxngPill = document.getElementById('searxng-pill');

const btnOpenGraph = document.getElementById('btn-open-graph');
const graphModal = document.getElementById('graph-modal');
const graphClose = document.getElementById('graph-close');
const knowledgeCanvas = document.getElementById('knowledge-canvas');
const graphInspector = document.getElementById('graph-inspector');

const readerModal = document.getElementById('reader-modal');
const readerTitle = document.getElementById('reader-title');
const readerMeta = document.getElementById('reader-meta');
const readerBody = document.getElementById('reader-body');
const readerClose = document.getElementById('reader-close');
const readerOpenLive = document.getElementById('reader-open-live');

let activeReaderUrl = '';
let graphNodesLayout = [];
let graphEdgesLayout = [];
let selectedGraphNodeId = null;

function syncModalState() {
  const anyOpen =
    !shieldPopover.classList.contains('hidden') ||
    !menuPopover.classList.contains('hidden') ||
    !graphModal.classList.contains('hidden') ||
    !readerModal.classList.contains('hidden');
  void window.noktir.setModalOpen(anyOpen);
}

function closeAllOverlays() {
  shieldPopover.classList.add('hidden');
  menuPopover.classList.add('hidden');
  graphModal.classList.add('hidden');
  readerModal.classList.add('hidden');
  syncModalState();
}

function appendHighlightedText(container, text, terms) {
  if (!terms || terms.length === 0) {
    container.textContent = text;
    return;
  }
  const escaped = terms
    .filter((t) => t && t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) {
    container.textContent = text;
    return;
  }

  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  let lastIndex = 0;
  for (const match of text.matchAll(regex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      container.appendChild(document.createTextNode(text.slice(lastIndex, idx)));
    }
    const mark = document.createElement('mark');
    mark.textContent = match[0];
    container.appendChild(mark);
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < text.length) {
    container.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function createFallbackTabIcon(mode) {
  const wrap = document.createElement('span');
  wrap.className = 'tab-fallback-icon';
  wrap.innerHTML =
    mode === 'ghost'
      ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 10h.01M15 10h.01M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8"/></svg>';
  return wrap;
}

function renderTabs(state) {
  tabsContainer.innerHTML = '';
  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = `tab ${tab.mode}${tab.id === state.activeTabId ? ' active' : ''}`;
    el.onclick = () => {
      closeAllOverlays();
      void window.noktir.switchTab(tab.id);
    };

    if (tab.favicon) {
      const img = document.createElement('img');
      img.className = 'tab-favicon';
      img.src = tab.favicon;
      img.onerror = () => img.replaceWith(createFallbackTabIcon(tab.mode));
      el.appendChild(img);
    } else {
      el.appendChild(createFallbackTabIcon(tab.mode));
    }

    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.isLoading ? `Loading… ${tab.title}` : tab.title;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.textContent = '×';
    closeBtn.title = 'Close Tab (Ctrl+W)';
    closeBtn.onclick = (e) => {
      e.stopPropagation();
      void window.noktir.closeTab(tab.id);
    };

    el.append(title, closeBtn);
    tabsContainer.appendChild(el);
  }
}

function renderState(state) {
  renderTabs(state);

  const blocked = state.totalBlockedCount || 0;
  blockedBadge.textContent = blocked > 99 ? '99+' : String(blocked);
  blockedBadge.classList.toggle('hidden', blocked === 0);
  shieldTotalLabel.textContent = `${blocked} blocked`;
  statBlocked.textContent = String(blocked);
  statDocs.textContent = String(state.vaultStats?.totalDocs || 0);

  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  if (activeTab) {
    const isGhost = activeTab.mode === 'ghost';
    modeChip.classList.toggle('hidden', !isGhost);
    omnibarLock.classList.toggle('ghost', isGhost);
    ntpModeSubtitle.textContent = isGhost
      ? 'Ghost Mode • RAM-Only Zero Trace'
      : 'Private Knowledge Browser';

    btnBack.disabled = !activeTab.canGoBack;
    btnForward.disabled = !activeTab.canGoForward;
    btnVaultStar.classList.toggle('hidden', isGhost || !activeTab.url);
    btnVaultStar.classList.toggle('saved', Boolean(activeTab.lastIndexedAt));

    if (document.activeElement !== omnibarInput) {
      omnibarInput.value = activeTab.url || '';
    }
  }

  newtabPage.classList.toggle('hidden', !state.showHomeOverlay);
  btnHome.classList.toggle('active', state.showHomeOverlay);

  if (state.recentBlocked && state.recentBlocked.length > 0) {
    blockedList.innerHTML = '';
    for (const item of state.recentBlocked) {
      const row = document.createElement('div');
      row.className = 'blocked-row';

      const dom = document.createElement('div');
      dom.className = 'blocked-domain';
      dom.textContent = item.domain;

      const meta = document.createElement('div');
      meta.style.color = '#8f9bb3';
      meta.textContent = `${item.reason} • ${new Date(item.timestamp).toLocaleTimeString()}`;

      row.append(dom, meta);
      blockedList.appendChild(row);
    }
  } else {
    blockedList.innerHTML = '<div class="empty-note">No trackers intercepted yet.</div>';
  }
}

async function openOfflineReader(docId) {
  const doc = await window.noktir.vaultGetDoc(docId);
  if (!doc) return;

  shieldPopover.classList.add('hidden');
  menuPopover.classList.add('hidden');
  graphModal.classList.add('hidden');

  activeReaderUrl = doc.url;
  readerTitle.textContent = doc.title;
  readerMeta.textContent = `${doc.domain} • ${doc.wordCount} words • Saved ${new Date(doc.savedAt).toLocaleString()} • ${doc.url}`;
  readerBody.innerHTML = doc.snapshotHtml;
  readerModal.classList.remove('hidden');
  syncModalState();
}

async function refreshRecentTiles() {
  const res = await window.noktir.vaultSearch('', 'hybrid');
  statDocs.textContent = String(res.stats.totalDocs);

  if (!res.hits || res.hits.length === 0) {
    recentVaultStrip.classList.add('hidden');
    return;
  }

  recentVaultStrip.classList.remove('hidden');
  recentTiles.innerHTML = '';
  for (const hit of res.hits.slice(0, 6)) {
    const btn = document.createElement('button');
    btn.className = 'recent-tile';
    btn.onclick = () => {
      closeAllOverlays();
      void window.noktir.openUrlInActive(hit.url);
    };

    const t = document.createElement('span');
    t.className = 'recent-tile-title';
    t.textContent = hit.title;

    const d = document.createElement('span');
    d.className = 'recent-tile-domain';
    d.textContent = hit.domain;

    btn.append(t, d);
    recentTiles.appendChild(btn);
  }
}

async function runVaultSearch() {
  const q = vaultSearchInput.value.trim();
  const hasQuery = q.length > 0;

  btnClearSearch.classList.toggle('hidden', !hasQuery);
  speedDialSection.classList.toggle('hidden', hasQuery);
  searchResultsSurface.classList.toggle('hidden', !hasQuery);
  newtabCenter.classList.toggle('searching', hasQuery);

  if (!hasQuery) {
    await refreshRecentTiles();
    return;
  }

  const mode = rankModeSelect.value;
  const res = await window.noktir.vaultSearch(q, mode);
  statLatency.textContent = `${res.elapsedMs} ms`;
  statDocs.textContent = String(res.stats.totalDocs);
  resultsHeading.textContent = `From Your Vault (${res.hits.length})`;

  resultsList.innerHTML = '';
  if (res.hits.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No saved Vault pages matched that query yet.';
    resultsList.appendChild(empty);
    return;
  }

  for (const hit of res.hits) {
    const card = document.createElement('div');
    card.className = 'result-card';

    const top = document.createElement('div');
    top.className = 'result-top';

    const title = document.createElement('div');
    title.className = 'result-title';
    title.textContent = hit.title;
    title.onclick = () => window.noktir.openUrlInActive(hit.url);

    const score = document.createElement('div');
    score.className = 'result-score';
    score.textContent = `Score ${hit.score}`;

    const url = document.createElement('div');
    url.className = 'result-url';
    url.textContent = hit.url;

    const snippet = document.createElement('div');
    snippet.className = 'result-snippet';
    appendHighlightedText(snippet, hit.snippet, hit.matchedTerms);

    const actions = document.createElement('div');
    actions.className = 'result-actions';

    if (hit.matchType) {
      const badge = document.createElement('span');
      badge.className = `match-badge ${hit.matchType}`;
      badge.textContent = hit.matchType === 'hybrid' ? 'Hybrid RRF' : hit.matchType === 'semantic' ? 'Semantic' : 'BM25';
      actions.appendChild(badge);
    }

    const btnLive = document.createElement('button');
    btnLive.className = 'mini-btn';
    btnLive.textContent = 'Open Page';
    btnLive.onclick = () => window.noktir.openUrlInActive(hit.url);

    const btnOffline = document.createElement('button');
    btnOffline.className = 'mini-btn primary';
    btnOffline.textContent = 'Read Offline';
    btnOffline.onclick = () => void openOfflineReader(hit.id);

    actions.append(btnLive, btnOffline);
    top.append(title, score);
    card.append(top, url, snippet, actions);
    resultsList.appendChild(card);
  }
}

async function runWebSearch() {
  const q = vaultSearchInput.value.trim();
  if (!q) return;

  const preferSearxng = providerSelect.value === 'searxng';
  webResultsList.innerHTML = '<div class="empty-note">Searching privately…</div>';
  const res = await window.noktir.webSearch(q, preferSearxng);
  webLatency.textContent = `${res.source.toUpperCase()} • ${res.elapsedMs} ms`;
  if (res.source === 'searxng') {
    updateSearxngBadge(res.online);
  }

  webResultsList.innerHTML = '';

  if (!res.online || !res.results || res.results.length === 0) {
    const box = document.createElement('div');
    box.className = 'offline-hint-box';
    box.innerHTML = 'Direct inline preview was unavailable for this query. Open it privately in a browser tab:';
    const ddgBtn = document.createElement('button');
    ddgBtn.className = 'mini-btn';
    ddgBtn.style.marginTop = '8px';
    ddgBtn.textContent = `Search "${q}" on DuckDuckGo →`;
    ddgBtn.onclick = () => window.noktir.navigate(q, 'duckduckgo');
    box.appendChild(ddgBtn);
    webResultsList.appendChild(box);
    return;
  }

  for (const item of res.results) {
    const card = document.createElement('div');
    card.className = 'result-card';

    const title = document.createElement('div');
    title.className = 'result-title';
    title.textContent = item.title;
    title.onclick = () => window.noktir.openUrlInActive(item.url);

    const url = document.createElement('div');
    url.className = 'result-url';
    url.textContent = item.url;

    const snippet = document.createElement('div');
    snippet.className = 'result-snippet';
    snippet.textContent = item.snippet || '';

    const actions = document.createElement('div');
    actions.className = 'result-actions';

    const openBtn = document.createElement('button');
    openBtn.className = 'mini-btn';
    openBtn.textContent = 'Open';
    openBtn.onclick = () => window.noktir.openUrlInActive(item.url);

    const ghostBtn = document.createElement('button');
    ghostBtn.className = 'mini-btn';
    ghostBtn.textContent = 'Open in Ghost';
    ghostBtn.onclick = () => window.noktir.newTab('ghost', item.url);

    actions.append(openBtn, ghostBtn);
    card.append(title, url, snippet, actions);
    webResultsList.appendChild(card);
  }
}

const DOMAIN_COLORS = ['#58a6ff', '#34d399', '#a78bfa', '#f472b6', '#fbbf24', '#fb7185'];

function drawKnowledgeGraph() {
  const ctx = knowledgeCanvas.getContext('2d');
  if (!ctx) return;

  const rect = knowledgeCanvas.getBoundingClientRect();
  const width = Math.max(400, Math.floor(rect.width || 820));
  const height = 480;
  knowledgeCanvas.width = width;
  knowledgeCanvas.height = height;

  ctx.clearRect(0, 0, width, height);

  if (graphNodesLayout.length === 0) {
    ctx.fillStyle = '#8f9bb3';
    ctx.font = '14px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Browse pages in Vault Mode to populate your Topic Knowledge Graph.', width / 2, height / 2);
    return;
  }

  const byId = new Map(graphNodesLayout.map((n) => [n.id, n]));

  for (const edge of graphEdgesLayout) {
    const a = byId.get(edge.source);
    const b = byId.get(edge.target);
    if (!a || !b) continue;

    const highlighted = selectedGraphNodeId === a.id || selectedGraphNodeId === b.id;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.strokeStyle = highlighted ? 'rgba(88, 166, 255, 0.8)' : `rgba(143, 155, 179, ${0.18 + edge.weight * 0.28})`;
    ctx.lineWidth = highlighted ? 2.2 : 1.1;
    ctx.stroke();
  }

  for (const node of graphNodesLayout) {
    const isSelected = node.id === selectedGraphNodeId;
    const radius = Math.min(18, 7 + Math.sqrt(node.degree + 1) * 2.5);

    ctx.beginPath();
    ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    ctx.lineWidth = isSelected ? 3 : 1.5;
    ctx.strokeStyle = isSelected ? '#ffffff' : '#14171f';
    ctx.stroke();

    ctx.fillStyle = isSelected ? '#ffffff' : '#cbd5e1';
    ctx.font = isSelected ? 'bold 11.5px Segoe UI, sans-serif' : '11px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    const label = node.title.length > 24 ? `${node.title.slice(0, 22)}…` : node.title;
    ctx.fillText(label, node.x, node.y + radius + 13);
  }
}

function renderGraphInspector(node) {
  graphInspector.innerHTML = '';
  const heading = document.createElement('h3');
  heading.textContent = node.title;

  const dom = document.createElement('div');
  dom.className = 'result-url';
  dom.textContent = `${node.domain} • ${node.wordCount} words • ${node.degree} links`;

  const kwRow = document.createElement('div');
  kwRow.className = 'kw-row';
  for (const kw of node.topKeywords) {
    const pill = document.createElement('span');
    pill.className = 'kw-pill';
    pill.textContent = `#${kw}`;
    kwRow.appendChild(pill);
  }

  const actions = document.createElement('div');
  actions.className = 'result-actions';

  const openLive = document.createElement('button');
  openLive.className = 'mini-btn';
  openLive.textContent = 'Open Live';
  openLive.onclick = () => {
    closeAllOverlays();
    void window.noktir.openUrlInActive(node.url);
  };

  const openSnap = document.createElement('button');
  openSnap.className = 'mini-btn primary';
  openSnap.textContent = 'Read Offline';
  openSnap.onclick = () => void openOfflineReader(node.id);

  actions.append(openLive, openSnap);
  graphInspector.append(heading, dom, kwRow, actions);
}

async function openKnowledgeGraph() {
  closeAllOverlays();
  graphModal.classList.remove('hidden');
  syncModalState();

  const payload = await window.noktir.vaultGraph();
  const rect = knowledgeCanvas.getBoundingClientRect();
  const width = Math.max(600, Math.floor(rect.width || 820));
  const height = 480;
  const cx = width / 2;
  const cy = height / 2;

  const nodes = payload.nodes.map((node, idx) => {
    const angle = (idx / Math.max(1, payload.nodes.length)) * Math.PI * 2;
    const ring = 90 + (idx % 3) * 45;
    const colorIdx = Math.max(0, payload.domains.indexOf(node.domain));
    return {
      ...node,
      x: cx + Math.cos(angle) * ring,
      y: cy + Math.sin(angle) * ring,
      vx: 0,
      vy: 0,
      color: DOMAIN_COLORS[colorIdx % DOMAIN_COLORS.length],
    };
  });

  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (let step = 0; step < 70; step += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const dx = nodes[j].x - nodes[i].x;
        const dy = nodes[j].y - nodes[i].y;
        const distSq = Math.max(400, dx * dx + dy * dy);
        const force = 2600 / distSq;
        const dist = Math.sqrt(distSq);
        nodes[i].vx -= (dx / dist) * force;
        nodes[i].vy -= (dy / dist) * force;
        nodes[j].vx += (dx / dist) * force;
        nodes[j].vy += (dy / dist) * force;
      }
    }

    for (const edge of payload.edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const pull = (dist - 125) * 0.04 * edge.weight;
      a.vx += (dx / dist) * pull;
      a.vy += (dy / dist) * pull;
      b.vx -= (dx / dist) * pull;
      b.vy -= (dy / dist) * pull;
    }

    for (const n of nodes) {
      n.vx = (n.vx + (cx - n.x) * 0.012) * 0.82;
      n.vy = (n.vy + (cy - n.y) * 0.012) * 0.82;
      n.x = Math.max(48, Math.min(width - 48, n.x + n.vx));
      n.y = Math.max(36, Math.min(height - 42, n.y + n.vy));
    }
  }

  graphNodesLayout = nodes;
  graphEdgesLayout = payload.edges;
  drawKnowledgeGraph();
}

function updateSearxngBadge(online) {
  if (online) {
    searxngPill.textContent = 'SearXNG :18080 Ready';
    searxngPill.className = 'footer-status online';
    providerSelect.value = 'searxng';
  } else {
    searxngPill.textContent = 'Direct Private Search';
    searxngPill.className = 'footer-status online';
    providerSelect.value = 'duckduckgo';
  }
}

// Window Controls
winMin.addEventListener('click', () => window.noktir.winMinimize());
winMax.addEventListener('click', () => window.noktir.winMaximize());
winClose.addEventListener('click', () => window.noktir.winClose());

// Navigation & Tabs
omnibarForm.addEventListener('submit', (e) => {
  e.preventDefault();
  closeAllOverlays();
  void window.noktir.navigate(omnibarInput.value, providerSelect.value);
});

ntpSearchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  void runVaultSearch();
  void runWebSearch();
});

btnBack.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.back();
});
btnForward.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.forward();
});
btnReload.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.reload();
});
btnHome.addEventListener('click', async () => {
  closeAllOverlays();
  await window.noktir.toggleHome();
  await runVaultSearch();
});

btnNewVault.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.newTab('vault');
});
btnNewGhost.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.newTab('ghost');
});

btnVaultStar.addEventListener('click', async () => {
  await window.noktir.vaultSaveActive();
});

shieldBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  menuPopover.classList.add('hidden');
  shieldPopover.classList.toggle('hidden');
  syncModalState();
});

btnOpenMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  shieldPopover.classList.add('hidden');
  menuPopover.classList.toggle('hidden');
  syncModalState();
});

menuNewVault.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.newTab('vault');
});
menuNewGhost.addEventListener('click', () => {
  closeAllOverlays();
  void window.noktir.newTab('ghost');
});
menuOpenGraph.addEventListener('click', () => void openKnowledgeGraph());
btnOpenGraph.addEventListener('click', () => void openKnowledgeGraph());
graphClose.addEventListener('click', () => closeAllOverlays());
readerClose.addEventListener('click', () => closeAllOverlays());

readerOpenLive.addEventListener('click', () => {
  if (activeReaderUrl) {
    closeAllOverlays();
    void window.noktir.openUrlInActive(activeReaderUrl);
  }
});

knowledgeCanvas.addEventListener('click', (e) => {
  const rect = knowledgeCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  for (const node of graphNodesLayout) {
    const dx = node.x - x;
    const dy = node.y - y;
    if (dx * dx + dy * dy <= 22 * 22) {
      selectedGraphNodeId = node.id;
      drawKnowledgeGraph();
      renderGraphInspector(node);
      break;
    }
  }
});

vaultSearchInput.addEventListener('input', () => {
  void runVaultSearch();
});

btnClearSearch.addEventListener('click', () => {
  vaultSearchInput.value = '';
  void runVaultSearch();
  vaultSearchInput.focus();
});

rankModeSelect.addEventListener('change', () => {
  void runVaultSearch();
});

btnClearVault.addEventListener('click', async () => {
  await window.noktir.vaultClear();
  closeAllOverlays();
  await runVaultSearch();
});

for (const tile of document.querySelectorAll('.dial-tile[data-url]')) {
  tile.addEventListener('click', () => {
    const url = tile.getAttribute('data-url');
    if (url) {
      closeAllOverlays();
      void window.noktir.openUrlInActive(url);
    }
  });
}

document.addEventListener('click', (e) => {
  const target = e.target;
  if (!shieldPopover.contains(target) && !shieldBtn.contains(target)) {
    shieldPopover.classList.add('hidden');
  }
  if (!menuPopover.contains(target) && !btnOpenMenu.contains(target)) {
    menuPopover.classList.add('hidden');
  }
  syncModalState();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAllOverlays();
  }
});

window.noktir.onState((state) => {
  renderState(state);
  if (state.showHomeOverlay) {
    void runVaultSearch();
  }
});

window.noktir.onShortcut((action) => {
  closeAllOverlays();
  if (action === 'focus-newtab-search') {
    vaultSearchInput.focus();
    vaultSearchInput.select();
  } else if (action === 'focus-omnibar') {
    omnibarInput.focus();
    omnibarInput.select();
  }
});

void (async () => {
  const [initial, searxngOk] = await Promise.all([
    window.noktir.getState(),
    window.noktir.searxngStatus(),
  ]);
  updateSearxngBadge(searxngOk);
  renderState(initial);
  await runVaultSearch();
})();
