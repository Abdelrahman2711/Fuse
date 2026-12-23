import { join } from 'node:path';
import { getTelemetrySnapshot } from '@fuse/agent-core';
import { IPC_TELEMETRY_CHANNEL } from '@fuse/shared';
import { app, BrowserWindow } from 'electron';
import { registerIpcHandlers } from './ipc.ts';

const TELEMETRY_INTERVAL_MS = 2000;

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'Fuse',
    backgroundColor: '#0B0F17',
    autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js') },
  });

  // The page holds the window.fuse bridge, so it must never open or navigate to another address.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => {
    if (event.url !== window.webContents.getURL()) event.preventDefault();
  });

  const telemetryTimer = setInterval(() => {
    window.webContents.send(IPC_TELEMETRY_CHANNEL, getTelemetrySnapshot());
  }, TELEMETRY_INTERVAL_MS);
  window.on('closed', () => clearInterval(telemetryTimer));

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

void app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
