import { join } from 'node:path';
import { getTelemetrySnapshot, stopOllama } from '@fuse/agent-core';
import { IPC_TELEMETRY_CHANNEL } from '@fuse/shared';
import { app, BrowserWindow, dialog } from 'electron';
import { openStore } from './db/index.ts';
import type { Execution } from './execution.ts';
import { registerIpcHandlers } from './ipc.ts';
import { receiveCallback, registerProtocol } from './sign-in.ts';
import iconIco from '../resources/icon.ico?asset';
import iconPng from '../resources/icon.png?asset';

const TELEMETRY_INTERVAL_MS = 2000;
const QUIT_TIMEOUT_MS = 8000;

let execution: Execution | null = null;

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
    backgroundColor: '#050507',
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

function showWindow(): void {
  const window = BrowserWindow.getAllWindows()[0];
  if (window?.isMinimized()) window.restore();
  window?.focus();
}

function start(): void {
  registerProtocol();
  // On Windows and Linux the browser starts Fuse with the address as an argument.
  receiveCallback(process.argv);
  app
    .whenReady()
    .then(() => {
      execution = registerIpcHandlers(openStore(join(app.getPath('userData'), 'fuse.db')));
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

app.on('second-instance', (_event, argv) => {
  receiveCallback(argv);
  showWindow();
});

// macOS sends the address to the app that already runs.
app.on('open-url', (event, url) => {
  event.preventDefault();
  receiveCallback([url]);
  showWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Agents, checks, and the Ollama that Fuse started must not outlive it.
app.on('will-quit', (event) => {
  if (!execution) return;
  event.preventDefault();
  const ending = Promise.allSettled([execution.shutdown(), stopOllama()]);
  execution = null;
  const timeout = new Promise((resolve) => setTimeout(resolve, QUIT_TIMEOUT_MS));
  void Promise.race([ending, timeout]).then(() => app.exit());
});
