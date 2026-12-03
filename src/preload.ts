import { contextBridge, ipcRenderer } from 'electron';

export interface NoktirAPI {
  getState: () => Promise<unknown>;
  winMinimize: () => Promise<void>;
  winMaximize: () => Promise<void>;
  winClose: () => Promise<void>;
  newTab: (mode: 'vault' | 'ghost', url?: string) => Promise<string>;
  switchTab: (id: string) => Promise<void>;
  closeTab: (id: string) => Promise<void>;
  navigate: (input: string, provider?: 'searxng' | 'duckduckgo') => Promise<void>;
  openUrlInActive: (url: string) => Promise<void>;
  toggleHome: (show?: boolean) => Promise<void>;
  setModalOpen: (open: boolean) => Promise<void>;
  vaultSaveActive: () => Promise<boolean>;
  back: () => Promise<void>;
  forward: () => Promise<void>;
  reload: () => Promise<void>;
  vaultSearch: (query: string, mode?: 'hybrid' | 'lexical') => Promise<unknown>;
  vaultGraph: () => Promise<unknown>;
  vaultGetDoc: (id: number) => Promise<unknown>;
  vaultClear: () => Promise<unknown>;
  webSearch: (query: string, preferSearxng?: boolean) => Promise<unknown>;
  searxngStatus: () => Promise<boolean>;
  onState: (callback: (state: unknown) => void) => () => void;
  onShortcut: (callback: (action: string) => void) => () => void;
}

const api: NoktirAPI = {
  getState: () => ipcRenderer.invoke('noktir:get-state'),
  winMinimize: () => ipcRenderer.invoke('noktir:win-minimize'),
  winMaximize: () => ipcRenderer.invoke('noktir:win-maximize'),
  winClose: () => ipcRenderer.invoke('noktir:win-close'),
  newTab: (mode, url) => ipcRenderer.invoke('noktir:new-tab', mode, url),
  switchTab: (id) => ipcRenderer.invoke('noktir:switch-tab', id),
  closeTab: (id) => ipcRenderer.invoke('noktir:close-tab', id),
  navigate: (input, provider = 'searxng') => ipcRenderer.invoke('noktir:navigate', input, provider),
  openUrlInActive: (url) => ipcRenderer.invoke('noktir:open-url-in-active', url),
  toggleHome: (show) => ipcRenderer.invoke('noktir:toggle-home', show),
  setModalOpen: (open) => ipcRenderer.invoke('noktir:set-modal-open', open),
  vaultSaveActive: () => ipcRenderer.invoke('noktir:vault-save-active'),
  back: () => ipcRenderer.invoke('noktir:back'),
  forward: () => ipcRenderer.invoke('noktir:forward'),
  reload: () => ipcRenderer.invoke('noktir:reload'),
  vaultSearch: (query, mode = 'hybrid') => ipcRenderer.invoke('noktir:vault-search', query, mode),
  vaultGraph: () => ipcRenderer.invoke('noktir:vault-graph'),
  vaultGetDoc: (id) => ipcRenderer.invoke('noktir:vault-get-doc', id),
  vaultClear: () => ipcRenderer.invoke('noktir:vault-clear'),
  webSearch: (query, preferSearxng = true) => ipcRenderer.invoke('noktir:web-search', query, preferSearxng),
  searxngStatus: () => ipcRenderer.invoke('noktir:searxng-status'),
  onState: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
    ipcRenderer.on('noktir:state', listener);
    return () => ipcRenderer.removeListener('noktir:state', listener);
  },
  onShortcut: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, action: string) => callback(action);
    ipcRenderer.on('noktir:shortcut', listener);
    return () => ipcRenderer.removeListener('noktir:shortcut', listener);
  },
};

contextBridge.exposeInMainWorld('noktir', api);
