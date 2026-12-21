'use strict';

const {
  app, BrowserWindow, shell, dialog, clipboard, safeStorage
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

let backend = null;
let mainWindow = null;
let backendClosed = false;
let pendingAdminPassword = null;

function credentialFile() {
  return path.join(
    app.getPath('userData'),
    '.nrs-first-admin-password.enc'
  );
}

function generateAdminPassword() {
  const alphabet =
    'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(22);
  return Array.from(bytes, value =>
    alphabet[value % alphabet.length]
  ).join('');
}

async function showFirstAdminCredentials() {
  if (!pendingAdminPassword || !mainWindow) return;

  const password = pendingAdminPassword;
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'إعداد حساب المدير العام',
    message:
      'تم إنشاء حساب المدير العام لأول مرة.\n\n' +
      'اسم المستخدم: admin\n\n' +
      'كلمة المرور الأولية:\n' + password +
      '\n\nانسخ كلمة المرور واحفظها في مكان آمن.',
    buttons: ['نسخ كلمة المرور', 'لاحقاً'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });

  if (result.response !== 0) return;

  clipboard.writeText(password);
  fs.unlinkSync(credentialFile());
  pendingAdminPassword = null;

  await dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'تم النسخ',
    message: 'تم نسخ كلمة مرور المدير العام. احفظها في مكان آمن.',
    buttons: ['موافق']
  });
}

app.setName('N.R.S. CASH PRO TEST');

// Set the persistent user data directory before Electron becomes ready.
app.setPath(
  'userData',
  path.join(app.getPath('appData'), 'NRS CASH PRO TEST')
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

    // Create or recover the first administrator credentials securely.
    fs.mkdirSync(app.getPath('userData'), { recursive: true });

    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('تعذر تفعيل حماية بيانات الدخول على هذا الجهاز.');
    }

    const savedCredential = credentialFile();
    const hadPendingCredential = fs.existsSync(savedCredential);

    let initialPassword = hadPendingCredential
      ? safeStorage.decryptString(fs.readFileSync(savedCredential))
      : generateAdminPassword();

    if (!hadPendingCredential) {
      fs.writeFileSync(
        savedCredential,
        safeStorage.encryptString(initialPassword),
        { mode: 0o600 }
      );
    }

    process.env.INITIAL_ADMIN_PASSWORD = initialPassword;
    let bootstrapResult;

    try {
      bootstrapResult = require(path.join(__dirname, '..', 'bootstrap.js'));
    } finally {
      delete process.env.INITIAL_ADMIN_PASSWORD;
    }

    const adminCreatedMarker = path.join(
      process.env.DATA_DIR,
      '.nrs-initial-admin-created'
    );

    if (
      bootstrapResult && bootstrapResult.created ||
      hadPendingCredential && fs.existsSync(adminCreatedMarker)
    ) {
      pendingAdminPassword = initialPassword;
    } else {
      if (fs.existsSync(savedCredential)) {
        fs.unlinkSync(savedCredential);
      }
      pendingAdminPassword = null;
    }

    initialPassword = null;

    // Load the application server only after bootstrap completes.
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
      title: 'N.R.S. CASH PRO TEST',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    });

    mainWindow.once('ready-to-show', () => {
      mainWindow.show();
      showFirstAdminCredentials().catch(error => {
        console.error('First admin dialog failed:', error.message);
      });
    });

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
