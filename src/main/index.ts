import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { AnalysisResult, PipelineProgressEvent, SettingsUpdate } from '../shared/types';
import { checkBinaries, downloadMissingBinaries, updateYtDlp } from './binaries';
import { cancelActivePipeline, runAutoFixForHistoryItem, startAnalysisPipeline } from './pipeline';
import { getPromptTemplates } from './prompts';
import { detectBestGeminiModel, listGeminiModels } from './providers/gemini';
import { testLocalVlmConnection } from './providers/localVlm';
import { getSafeSettings, loadHistory, loadSettings, removeHistoryItem, saveSettings } from './store';
import { validateSingleYouTubeUrl } from './urlValidator';
import { validateSkillMarkdown } from './validator';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#09090b',
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Never open external links inside an Electron window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URL
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers() {
  // Window controls
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });
  ipcMain.handle('window:maximize-toggle', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    } else {
      mainWindow.maximize();
      return true;
    }
  });
  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });
  ipcMain.handle('window:is-maximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });

  // Binaries
  ipcMain.handle('binaries:check', () => checkBinaries());
  ipcMain.handle('binaries:download', async () => {
    return downloadMissingBinaries((progress) => {
      mainWindow?.webContents.send('binaries:progress', progress);
    });
  });
  ipcMain.handle('binaries:updateYtDlp', async () => {
    return updateYtDlp((progress) => {
      mainWindow?.webContents.send('binaries:progress', progress);
    });
  });

  // Settings & Prompts
  ipcMain.handle('settings:get', () => getSafeSettings());
  ipcMain.handle('settings:save', (_e, update: SettingsUpdate) => saveSettings(update));
  ipcMain.handle('settings:select-output-dir', async () => {
    if (!mainWindow) return null;
    const settings = loadSettings();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Output Folder for Generated SKILL.md Files',
      defaultPath: settings.outputDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });
  ipcMain.handle('prompts:get', () => getPromptTemplates());
  ipcMain.handle('gemini:listModels', (_e, apiKey?: string) => {
    const key = apiKey && apiKey.trim() ? apiKey.trim() : loadSettings().geminiApiKey;
    return listGeminiModels(key);
  });
  ipcMain.handle('gemini:detectTier', (_e, apiKey?: string) => {
    const key = apiKey && apiKey.trim() ? apiKey.trim() : loadSettings().geminiApiKey;
    return detectBestGeminiModel(key);
  });
  ipcMain.handle('local:test-connection', (_e, endpoint: string, apiKey?: string) =>
    testLocalVlmConnection(endpoint, apiKey)
  );

  // URL Validation & Pipeline
  ipcMain.handle('url:validate', (_e, rawUrl: string) => validateSingleYouTubeUrl(rawUrl));
  ipcMain.handle('pipeline:start', async (_e, url: string) => {
    return startAnalysisPipeline(url, (event: PipelineProgressEvent) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pipeline:progress', event);
      }
    });
  });
  ipcMain.handle('pipeline:cancel', () => {
    cancelActivePipeline();
  });
  ipcMain.handle('pipeline:auto-fix', (_e, historyId: string) => runAutoFixForHistoryItem(historyId));

  // History & Files
  ipcMain.handle('history:get', () => loadHistory());
  ipcMain.handle('history:open', (_e, id: string): AnalysisResult | null => {
    const item = loadHistory().find((h) => h.id === id);
    if (!item || !fs.existsSync(item.skillFilePath)) return null;
    const skillMarkdown = fs.readFileSync(item.skillFilePath, 'utf8');
    const blueprintMarkdown =
      item.blueprintFilePath && fs.existsSync(item.blueprintFilePath)
        ? fs.readFileSync(item.blueprintFilePath, 'utf8')
        : '';
    const { validation } = validateSkillMarkdown(skillMarkdown);
    return {
      item: { ...item, validation },
      skillMarkdown,
      blueprintMarkdown,
      validation,
    };
  });
  ipcMain.handle('history:delete', (_e, id: string, deleteFiles = false) =>
    removeHistoryItem(id, deleteFiles)
  );

  ipcMain.handle('file:save-as', async (_e, defaultFileName: string, content: string) => {
    if (!mainWindow) return { saved: false };
    const settings = loadSettings();
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save SKILL.md',
      defaultPath: path.join(settings.outputDir, defaultFileName),
      filters: [
        { name: 'Markdown Files', extensions: ['md'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePath) return { saved: false };
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { saved: true, filePath: res.filePath };
  });

  ipcMain.handle('file:open-folder', async (_e, filePath?: string) => {
    const settings = loadSettings();
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
    } else {
      fs.mkdirSync(settings.outputDir, { recursive: true });
      await shell.openPath(settings.outputDir);
    }
  });

  ipcMain.handle('app:openExternal', async (_e, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        await shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore invalid or non-HTTPS URLs
    }
  });

  ipcMain.handle('clipboard:write', (_e, text: string) => {
    clipboard.writeText(text);
  });
}

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    cancelActivePipeline();
    if (process.platform !== 'darwin') app.quit();
  });
}
