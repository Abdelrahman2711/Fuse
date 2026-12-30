import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { getTelemetrySnapshot } from '@fuse/agent-core';
import { IPC_TELEMETRY_CHANNEL } from '@fuse/shared';
import { app, BrowserWindow, dialog } from 'electron';
import { useLocalMock } from './local-mock.ts';
import { openStore } from './db/index.ts';
import { registerIpcHandlers, type Services } from './ipc.ts';
import iconIco from '../resources/icon.ico?asset';
import iconPng from '../resources/icon.png?asset';

const mock = useLocalMock(
  app.isPackaged,
  process.env.FUSE_MOCK_AUTH,
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
);
if (mock) app.setPath('userData', join(app.getPath('userData'), 'local-mock'));

const TELEMETRY_INTERVAL_MS = 2000;
const QUIT_TIMEOUT_MS = 8000;

let services: Services | null = null;

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    title: 'Fuse',
    icon: process.platform === 'win32' ? iconIco : iconPng,
    show: false,
    // The `shell` token from the renderer's index.css.
    backgroundColor: '#121318',
    // The page draws the title bar and its buttons. macOS keeps its own, centered on the page's brand row.
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 20, y: 30 },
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

/** Brings Fuse to the front, also while the user is in another app. */
function showWindow(): void {
  const window = BrowserWindow.getAllWindows()[0];
  if (!window || window.isFocused()) return;
  // Windows ignores focus() from an app in the background. Only a window that opens again may take the front.
  if (process.platform === 'win32') window.minimize();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function start(): void {
  app
    .whenReady()
    .then(async () => {
      const store = openStore(join(app.getPath('userData'), 'fuse.db'));
      if (mock) {
        const demo = join(app.getPath('userData'), 'Demo');
        // Repair the path even if a previous version already recorded it in SQLite.
        await mkdir(demo, { recursive: true });
        if (!store.listWorkspaces().length) store.addWorkspace(demo);
      }
      services = await registerIpcHandlers(store, showWindow, mock);
      createWindow();
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });
    })
    .catch((error: unknown) => {
      dialog.showErrorBox('Fuse could not start', String(error));
      app.exit(1);
    });
}

// A second Fuse would treat the first one's active runs as interrupted, so it hands over and leaves.
if (app.requestSingleInstanceLock()) start();
else app.exit();

app.on('second-instance', showWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Builds and checks must not outlive Fuse.
app.on('will-quit', (event) => {
  if (!services) return;
  event.preventDefault();
  const ending = services.shutdown().catch(() => {});
  services = null;
  const timeout = new Promise((resolve) => setTimeout(resolve, QUIT_TIMEOUT_MS));
  void Promise.race([ending, timeout]).then(() => app.exit());
});
