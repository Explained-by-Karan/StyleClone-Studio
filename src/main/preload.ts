import { contextBridge, ipcRenderer } from 'electron';
import {
  DownloadBinariesProgress,
  PipelineProgressEvent,
  SettingsUpdate,
  StyleCloneAPI,
} from '../shared/types';

const api: StyleCloneAPI = {
  // Window controls
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('window:maximize-toggle'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('window:is-maximized'),

  // Binaries
  checkBinaries: () => ipcRenderer.invoke('binaries:check'),
  downloadBinaries: () => ipcRenderer.invoke('binaries:download'),
  updateYtDlp: () => ipcRenderer.invoke('binaries:updateYtDlp'),
  onBinaryProgress: (cb: (progress: DownloadBinariesProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: DownloadBinariesProgress) => cb(data);
    ipcRenderer.on('binaries:progress', listener);
    return () => ipcRenderer.removeListener('binaries:progress', listener);
  },

  // Settings & Prompts
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (update: SettingsUpdate) => ipcRenderer.invoke('settings:save', update),
  selectOutputDir: () => ipcRenderer.invoke('settings:select-output-dir'),
  getPrompts: () => ipcRenderer.invoke('prompts:get'),
  listGeminiModels: (apiKey?: string) => ipcRenderer.invoke('gemini:listModels', apiKey),
  detectGeminiTier: (apiKey?: string) => ipcRenderer.invoke('gemini:detectTier', apiKey),
  testLocalConnection: (endpoint: string, apiKey?: string) =>
    ipcRenderer.invoke('local:test-connection', endpoint, apiKey),

  // Validation & Pipeline
  validateUrl: (rawUrl: string) => ipcRenderer.invoke('url:validate', rawUrl),
  startAnalysis: (url: string) => ipcRenderer.invoke('pipeline:start', url),
  cancelAnalysis: () => ipcRenderer.invoke('pipeline:cancel'),
  autoFixSkill: (historyId: string) => ipcRenderer.invoke('pipeline:auto-fix', historyId),
  onPipelineProgress: (cb: (event: PipelineProgressEvent) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: PipelineProgressEvent) => cb(data);
    ipcRenderer.on('pipeline:progress', listener);
    return () => ipcRenderer.removeListener('pipeline:progress', listener);
  },

  // History & Files
  getHistory: () => ipcRenderer.invoke('history:get'),
  openHistoryItem: (id: string) => ipcRenderer.invoke('history:open', id),
  deleteHistoryItem: (id: string, deleteFiles?: boolean) =>
    ipcRenderer.invoke('history:delete', id, deleteFiles),
  saveSkillAs: (defaultFileName: string, content: string) =>
    ipcRenderer.invoke('file:save-as', defaultFileName, content),
  openFolder: (filePath?: string) => ipcRenderer.invoke('file:open-folder', filePath),
  openExternal: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  copyToClipboard: (text: string) => ipcRenderer.invoke('clipboard:write', text),
};

contextBridge.exposeInMainWorld('styleClone', api);
