import { join } from 'node:path';
import { getTelemetrySnapshot } from '@fuse/agent-core';
import { IPC_TELEMETRY_CHANNEL } from '@fuse/shared';
import { app, BrowserWindow, dialog } from 'electron';
import { openStore } from './db/index.ts';
import { registerIpcHandlers } from './ipc.ts';

const TELEMETRY_INTERVAL_MS = 2000;

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    title: 'Fuse',
    show: false,
    backgroundColor: '#0B0F17',
    // The OS draws the window buttons over the page's own title bar, which keeps Windows snap layouts.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0B0F17', symbolColor: '#CBD5E1', height: 48 },
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js') },
  });

  window.once('ready-to-show', () => window.show());

  // The page holds the window.fuse bridge, so it must never open or navigate to another address.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => {
    if (event.url !== window.webContents.getURL()) event.preventDefault();
  });

  const telemetryTimer = setInterval(() => {
    void getTelemetrySnapshot().then((snapshot) => {
      if (!window.isDestroyed()) window.webContents.send(IPC_TELEMETRY_CHANNEL, snapshot);
    });
  }, TELEMETRY_INTERVAL_MS);
  window.on('closed', () => clearInterval(telemetryTimer));

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app
  .whenReady()
  .then(() => {
    registerIpcHandlers(openStore(join(app.getPath('userData'), 'fuse.db')));
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  })
  .catch((error: unknown) => {
    dialog.showErrorBox('Fuse could not start', String(error));
    app.exit(1);
  });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
