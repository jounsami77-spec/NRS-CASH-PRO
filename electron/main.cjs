'use strict';

const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');

let backend = null;
let mainWindow = null;
let backendClosed = false;

app.setName('N.R.S. CASH PRO');

// Set the persistent user data directory before Electron becomes ready.
app.setPath(
  'userData',
  path.join(app.getPath('appData'), 'NRS CASH PRO')
);

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  async function startBackend() {
    // Windows data is kept outside the installation directory.
    process.env.DATA_DIR = path.join(app.getPath('userData'), 'data');
    process.env.PORT = '0';
    process.env.HOST = '127.0.0.1';

    // Load the existing application server after setting its private data path.
    backend = require(path.join(__dirname, '..', 'server.js'));

    await new Promise((resolve, reject) => {
      backend.server.once('error', reject);
      backend.server.listen(0, '127.0.0.1', resolve);
    });

    const address = backend.server.address();
    if (!address || !address.port) {
      throw new Error('تعذر تشغيل خادم التطبيق المحلي');
    }
    return address.port;
  }

  function createWindow(port) {
    const baseUrl = `http://127.0.0.1:${port}`;

    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1000,
      minHeight: 650,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: '#07130f',
      title: 'N.R.S. CASH PRO',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    });

    mainWindow.once('ready-to-show', () => mainWindow.show());

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://') || url.startsWith('http://')) {
        shell.openExternal(url).catch(() => {});
      }
      return { action: 'deny' };
    });

    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!url.startsWith(baseUrl)) event.preventDefault();
    });

    mainWindow.loadURL(baseUrl).catch((error) => {
      console.error('Window load failed:', error);
    });

    mainWindow.on('closed', () => {
      mainWindow = null;
    });
  }

  app.whenReady().then(async () => {
    try {
      const port = await startBackend();
      createWindow(port);
    } catch (error) {
      console.error('N.R.S. CASH PRO startup error:', error);
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && backend?.server?.listening) {
        createWindow(backend.server.address().port);
      }
    });
  });

  function closeBackend() {
    if (backendClosed || !backend) return;
    backendClosed = true;

    const { server, db } = backend;
    if (server.listening) {
      server.close(() => {
        try { db.close(); } catch (error) {
          console.error('Database close:', error.message);
        }
      });
    } else {
      try { db.close(); } catch (error) {
        console.error('Database close:', error.message);
      }
    }
  }

  app.on('before-quit', closeBackend);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
