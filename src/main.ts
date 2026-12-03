import { app, BrowserWindow, ipcMain, safeStorage, session, WebContents, WebContentsView } from 'electron';
import { autoUpdater } from 'electron-updater';
import { join } from 'node:path';
import { buildKnowledgeGraph } from './knowledgeGraph';
import { attachPrivacyFirewall, BlockedEvent, cleanTrackingUrl } from './privacyFirewall';
import { NoktirSearchEngine } from './searchEngine';
import { checkSearxngHealth, searchWebPrivate } from './searxngClient';
import { loadOrCreateMasterKey } from './vaultCrypto';

type TabMode = 'vault' | 'ghost';

interface TabRecord {
  id: string;
  title: string;
  url: string;
  favicon: string;
  mode: TabMode;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  blockedCount: number;
  lastIndexedAt: number | null;
  view: WebContentsView;
  partition: string;
}

const TOP_CHROME_HEIGHT = 82;

let mainWindow: BrowserWindow | null = null;
let searchEngine: NoktirSearchEngine;
let activeTabId: string | null = null;
let showHomeOverlay = true;
let modalOverlayOpen = false;
let tabCounter = 1;
let totalBlockedCount = 0;
const recentBlocked: BlockedEvent[] = [];
const tabs = new Map<string, TabRecord>();

function getPublicTabs() {
  return Array.from(tabs.values()).map((tab) => ({
    id: tab.id,
    title: tab.title,
    url: tab.url,
    favicon: tab.favicon,
    mode: tab.mode,
    isLoading: tab.isLoading,
    canGoBack: tab.canGoBack,
    canGoForward: tab.canGoForward,
    blockedCount: tab.blockedCount,
    lastIndexedAt: tab.lastIndexedAt,
  }));
}

function broadcastState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('noktir:state', {
    tabs: getPublicTabs(),
    activeTabId,
    showHomeOverlay,
    isMaximized: mainWindow.isMaximized(),
    totalBlockedCount,
    recentBlocked: recentBlocked.slice(0, 25),
    vaultStats: searchEngine.getStats(),
  });
}

function layoutActiveView(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const [width, height] = mainWindow.getContentSize();
  for (const tab of tabs.values()) {
    const isVisible = !showHomeOverlay && !modalOverlayOpen && tab.id === activeTabId;
    if (isVisible) {
      if (!mainWindow.contentView.children.includes(tab.view)) {
        mainWindow.contentView.addChildView(tab.view);
      }
      tab.view.setBounds({
        x: 0,
        y: TOP_CHROME_HEIGHT,
        width: Math.max(0, width),
        height: Math.max(0, height - TOP_CHROME_HEIGHT),
      });
    } else if (mainWindow.contentView.children.includes(tab.view)) {
      mainWindow.contentView.removeChildView(tab.view);
    }
  }
}

function normalizeUserInput(input: string, searchProvider: 'searxng' | 'duckduckgo' = 'searxng'): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) {
    return cleanTrackingUrl(trimmed).cleanedUrl;
  }

  if (!trimmed.includes(' ') && (/^[a-z0-9-]+(\.[a-z0-9-]+)+/i.test(trimmed) || /^localhost(:\d+)?/i.test(trimmed))) {
    const protocol = trimmed.startsWith('localhost') ? 'http://' : 'https://';
    return cleanTrackingUrl(`${protocol}${trimmed}`).cleanedUrl;
  }

  if (searchProvider === 'searxng') {
    return `http://127.0.0.1:18080/search?q=${encodeURIComponent(trimmed)}`;
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
}

function attachKeyboardShortcuts(wc: WebContents): void {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = process.platform === 'darwin' ? input.meta : input.control;
    if (!mod) return;

    const key = input.key.toLowerCase();
    if (key === 't' && !input.shift) {
      event.preventDefault();
      const tab = createTab('vault');
      activeTabId = tab.id;
      showHomeOverlay = true;
      layoutActiveView();
      broadcastState();
      mainWindow?.webContents.send('noktir:shortcut', 'focus-newtab-search');
    } else if (key === 'g' && input.shift) {
      event.preventDefault();
      const tab = createTab('ghost');
      activeTabId = tab.id;
      showHomeOverlay = true;
      layoutActiveView();
      broadcastState();
      mainWindow?.webContents.send('noktir:shortcut', 'focus-omnibar');
    } else if (key === 'w' && !input.shift) {
      event.preventDefault();
      if (activeTabId) {
        void closeTab(activeTabId);
      }
    } else if (key === 'k' && !input.shift) {
      event.preventDefault();
      showHomeOverlay = true;
      layoutActiveView();
      broadcastState();
      mainWindow?.webContents.send('noktir:shortcut', 'focus-newtab-search');
    } else if (key === 'l' && !input.shift) {
      event.preventDefault();
      mainWindow?.webContents.send('noktir:shortcut', 'focus-omnibar');
    }
  });
}

async function indexTabContents(record: TabRecord): Promise<boolean> {
  if (!record.url.startsWith('http')) return false;
  try {
    const html = await record.view.webContents.executeJavaScript('document.documentElement.outerHTML', true);
    if (typeof html === 'string' && html.length > 0) {
      const result = searchEngine.indexHtmlPage(record.url, html, record.title);
      if (result.indexed && result.doc) {
        record.lastIndexedAt = result.doc.savedAt;
        return true;
      }
      if (result.doc) {
        record.lastIndexedAt = result.doc.savedAt;
      }
    }
  } catch {
    // Ignore restricted pages
  }
  return false;
}

function createTab(mode: TabMode, initialUrl?: string): TabRecord {
  const id = `tab-${tabCounter++}`;
  const partition = mode === 'vault' ? 'persist:noktir-vault' : `noktir-ghost-${id}`;
  const tabSession = session.fromPartition(partition);

  attachPrivacyFirewall(tabSession, (event) => {
    totalBlockedCount += 1;
    recentBlocked.unshift(event);
    if (recentBlocked.length > 50) {
      recentBlocked.length = 50;
    }

    const active = activeTabId ? tabs.get(activeTabId) : undefined;
    if (active && active.partition === partition) {
      active.blockedCount += 1;
    }
    broadcastState();
  });

  const view = new WebContentsView({
    webPreferences: {
      session: tabSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const record: TabRecord = {
    id,
    title: mode === 'ghost' ? 'Private Ghost Tab' : 'New Tab',
    url: initialUrl || '',
    favicon: '',
    mode,
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    blockedCount: 0,
    lastIndexedAt: null,
    view,
    partition,
  };

  const wc = view.webContents;
  attachKeyboardShortcuts(wc);

  wc.setWindowOpenHandler(({ url }) => {
    const next = createTab(record.mode, url);
    activeTabId = next.id;
    showHomeOverlay = false;
    layoutActiveView();
    broadcastState();
    return { action: 'deny' };
  });

  wc.on('did-start-loading', () => {
    record.isLoading = true;
    broadcastState();
  });

  wc.on('did-navigate', (_event, url) => {
    record.url = url;
    record.favicon = '';
    record.lastIndexedAt = null;
    record.canGoBack = wc.navigationHistory.canGoBack();
    record.canGoForward = wc.navigationHistory.canGoForward();
    broadcastState();
  });

  wc.on('did-navigate-in-page', (_event, url) => {
    record.url = url;
    record.canGoBack = wc.navigationHistory.canGoBack();
    record.canGoForward = wc.navigationHistory.canGoForward();
    broadcastState();
  });

  wc.on('page-title-updated', (_event, title) => {
    record.title = title || record.url || 'Untitled';
    broadcastState();
  });

  wc.on('page-favicon-updated', (_event, favicons) => {
    if (Array.isArray(favicons) && favicons.length > 0) {
      record.favicon = favicons[0];
      broadcastState();
    }
  });

  wc.on('did-finish-load', async () => {
    record.isLoading = false;
    record.url = wc.getURL();
    record.title = wc.getTitle() || record.url;
    record.canGoBack = wc.navigationHistory.canGoBack();
    record.canGoForward = wc.navigationHistory.canGoForward();

    if (record.mode === 'vault') {
      await indexTabContents(record);
    }

    broadcastState();
  });

  tabs.set(id, record);

  if (initialUrl) {
    showHomeOverlay = false;
    void wc.loadURL(initialUrl);
  }

  return record;
}

async function closeTab(id: string): Promise<void> {
  const tab = tabs.get(id);
  if (!tab) return;

  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.contentView.children.includes(tab.view)) {
    mainWindow.contentView.removeChildView(tab.view);
  }

  if (tab.mode === 'ghost') {
    try {
      const ghostSession = session.fromPartition(tab.partition);
      await ghostSession.clearStorageData();
      await ghostSession.clearCache();
    } catch {
      // Ignore cleanup errors
    }
  }

  tab.view.webContents.close();
  tabs.delete(id);

  if (tabs.size === 0) {
    const fresh = createTab('vault');
    activeTabId = fresh.id;
    showHomeOverlay = true;
  } else if (activeTabId === id) {
    const nextTab = Array.from(tabs.values())[tabs.size - 1];
    activeTabId = nextTab.id;
    showHomeOverlay = !nextTab.url;
  }

  layoutActiveView();
  broadcastState();
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 890,
    minWidth: 920,
    minHeight: 600,
    frame: false,
    title: 'Noktir Browser',
    icon: join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#111318',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  attachKeyboardShortcuts(mainWindow.webContents);
  void mainWindow.loadFile(join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('resize', () => layoutActiveView());
  mainWindow.on('maximize', () => broadcastState());
  mainWindow.on('unmaximize', () => broadcastState());

  mainWindow.webContents.on('did-finish-load', () => {
    if (tabs.size === 0) {
      const initial = createTab('vault');
      activeTabId = initial.id;
      showHomeOverlay = true;
    }
    layoutActiveView();
    broadcastState();

    if (process.argv.includes('--smoke-test')) {
      console.log('NOKTIR_ELECTRON_SMOKE_OK', { tabs: tabs.size, title: mainWindow?.getTitle() });
      app.quit();
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('noktir:get-state', () => ({
    tabs: getPublicTabs(),
    activeTabId,
    showHomeOverlay,
    isMaximized: mainWindow?.isMaximized() ?? false,
    totalBlockedCount,
    recentBlocked: recentBlocked.slice(0, 25),
    vaultStats: searchEngine.getStats(),
  }));

  ipcMain.handle('noktir:win-minimize', () => mainWindow?.minimize());
  ipcMain.handle('noktir:win-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });
  ipcMain.handle('noktir:win-close', () => mainWindow?.close());

  ipcMain.handle('noktir:new-tab', (_e, mode: TabMode = 'vault', url?: string) => {
    const clean = url ? normalizeUserInput(url) : undefined;
    const tab = createTab(mode, clean);
    activeTabId = tab.id;
    showHomeOverlay = !clean;
    layoutActiveView();
    broadcastState();
    return tab.id;
  });

  ipcMain.handle('noktir:switch-tab', (_e, id: string) => {
    const tab = tabs.get(id);
    if (!tab) return;
    activeTabId = id;
    showHomeOverlay = !tab.url;
    layoutActiveView();
    broadcastState();
  });

  ipcMain.handle('noktir:close-tab', async (_e, id: string) => {
    await closeTab(id);
  });

  ipcMain.handle(
    'noktir:navigate',
    (_e, input: string, provider: 'searxng' | 'duckduckgo' = 'searxng') => {
      if (!activeTabId) return;
      const tab = tabs.get(activeTabId);
      if (!tab) return;

      const trimmed = input.trim();
      if (!trimmed || trimmed === 'noktir://home') {
        showHomeOverlay = true;
        layoutActiveView();
        broadcastState();
        return;
      }

      const targetUrl = normalizeUserInput(trimmed, provider);
      tab.url = targetUrl;
      showHomeOverlay = false;
      layoutActiveView();
      void tab.view.webContents.loadURL(targetUrl);
      broadcastState();
    }
  );

  ipcMain.handle('noktir:open-url-in-active', (_e, url: string) => {
    if (!activeTabId) return;
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    const clean = cleanTrackingUrl(url).cleanedUrl;
    tab.url = clean;
    showHomeOverlay = false;
    layoutActiveView();
    void tab.view.webContents.loadURL(clean);
    broadcastState();
  });

  ipcMain.handle('noktir:toggle-home', (_e, show?: boolean) => {
    showHomeOverlay = typeof show === 'boolean' ? show : !showHomeOverlay;
    layoutActiveView();
    broadcastState();
  });

  ipcMain.handle('noktir:set-modal-open', (_e, open: boolean) => {
    modalOverlayOpen = Boolean(open);
    layoutActiveView();
  });

  ipcMain.handle('noktir:vault-save-active', async () => {
    const tab = activeTabId ? tabs.get(activeTabId) : undefined;
    if (!tab || tab.mode === 'ghost') return false;
    const saved = await indexTabContents(tab);
    broadcastState();
    return saved;
  });

  ipcMain.handle('noktir:back', () => {
    const tab = activeTabId ? tabs.get(activeTabId) : undefined;
    if (tab && tab.view.webContents.navigationHistory.canGoBack()) {
      showHomeOverlay = false;
      layoutActiveView();
      tab.view.webContents.navigationHistory.goBack();
    }
  });

  ipcMain.handle('noktir:forward', () => {
    const tab = activeTabId ? tabs.get(activeTabId) : undefined;
    if (tab && tab.view.webContents.navigationHistory.canGoForward()) {
      showHomeOverlay = false;
      layoutActiveView();
      tab.view.webContents.navigationHistory.goForward();
    }
  });

  ipcMain.handle('noktir:reload', () => {
    const tab = activeTabId ? tabs.get(activeTabId) : undefined;
    if (tab && tab.url) {
      showHomeOverlay = false;
      layoutActiveView();
      tab.view.webContents.reload();
    }
  });

  ipcMain.handle('noktir:vault-search', (_e, query: string, mode: 'hybrid' | 'lexical' = 'hybrid') => {
    const start = performance.now();
    const trimmed = query.trim();
    const hits = trimmed
      ? mode === 'lexical'
        ? searchEngine.searchLexical(trimmed, 25)
        : searchEngine.search(trimmed, 25)
      : searchEngine.listRecent(25);
    const elapsedMs = Number((performance.now() - start).toFixed(2));
    return {
      hits,
      elapsedMs,
      stats: searchEngine.getStats(),
    };
  });

  ipcMain.handle('noktir:vault-graph', () => {
    return buildKnowledgeGraph(searchEngine.getAllDocuments());
  });

  ipcMain.handle('noktir:vault-get-doc', (_e, id: number) => {
    return searchEngine.getDocument(id);
  });

  ipcMain.handle('noktir:vault-clear', () => {
    searchEngine.clearVault();
    broadcastState();
    return searchEngine.getStats();
  });

  ipcMain.handle('noktir:web-search', async (_e, query: string, preferSearxng = true) => {
    return searchWebPrivate(query, preferSearxng);
  });

  ipcMain.handle('noktir:searxng-status', async () => {
    return checkSearxngHealth();
  });
}

void app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const keyPath = join(userDataDir, 'noktir-vault.key');
  const encryptedVaultPath = join(userDataDir, 'noktir-vault.enc');
  const legacyPlaintextPath = join(userDataDir, 'noktir-vault.json');

  const masterKey = loadOrCreateMasterKey(keyPath, safeStorage);
  searchEngine = new NoktirSearchEngine(encryptedVaultPath, {
    masterKey,
    legacyPlaintextPath,
  });

  registerIpcHandlers();
  createWindow();

  if (app.isPackaged && !process.argv.includes('--smoke-test')) {
    void autoUpdater.checkForUpdatesAndNotify().catch(() => {
      // Ignore update check failures when offline or before GitHub Releases are published
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
