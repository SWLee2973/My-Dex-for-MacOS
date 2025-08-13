import { app, BrowserWindow, ipcMain /*, session*/ } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn, execFileSync } from 'child_process';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let win = null;
let scrcpyProc = null;

// ✅ 프로덕션 감지: Electron은 app.isPackaged가 가장 신뢰됨
const isProd = app.isPackaged || process.env.NODE_ENV === 'production';
const NEXT_DEV_URL = process.env.NEXT_DEV_URL || 'http://localhost:3000';
const APP_URL = process.env.APP_URL || 'https://jjanglove-dex.vercel.app'; // Vercel URL

// ----- 실행 파일 탐색(패키지 환경 PATH 이슈 대비) -----
function findExec(cands, fallback) {
  for (const c of cands) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch {}
  }
  return fallback;
}
const scrcpyPath = () =>
  findExec(
    ['/opt/homebrew/bin/scrcpy','/usr/local/bin/scrcpy','/usr/bin/scrcpy','/bin/scrcpy','scrcpy'],
    'scrcpy'
  );
const adbPath = () =>
  findExec(
    ['/opt/homebrew/bin/adb','/usr/local/bin/adb','/usr/bin/adb','/bin/adb','adb'],
    'adb'
  );

// ----- 간단한 run helper (stdout/stderr 캡처) -----
function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { ...opts });
    let out = ''; let err = '';
    p.stdout?.on('data', d => out += d.toString());
    p.stderr?.on('data', d => err += d.toString());
    p.on('error', (e) => resolve({ code: -1, err: String(e), out }));
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

// ----- 시작 전 사전 점검: 바이너리/디바이스/디스플레이 -----
async function ensurePrereqs(preferredDisplayId) {
  const scrcpyBin = scrcpyPath();
  const adbBin = adbPath();

  try { fs.accessSync(scrcpyBin, fs.constants.X_OK); }
  catch { return { ok:false, reason:`scrcpy-not-found:${scrcpyBin}` }; }

  try { fs.accessSync(adbBin, fs.constants.X_OK); }
  catch { return { ok:false, reason:`adb-not-found:${adbBin}` }; }

  const devs = await run(adbBin, ['devices']);
  if (!devs.out.includes('\tdevice')) {
    return { ok:false, reason:`no-device:${devs.out.trim() || devs.err.trim()}` };
  }

  let ids = [];
  try {
    const out = execFileSync(adbBin, ['shell','dumpsys','display'], {
      encoding: 'utf8', maxBuffer: 10 * 1024 * 1024
    });
    ids = Array.from(out.matchAll(/mDisplayId=(\d+)/g)).map(m => parseInt(m[1], 10));
  } catch (e) {
    return { ok:false, reason:`dumpsys-failed:${String(e)}` };
  }
  if (!ids.length) return { ok:false, reason:'no-display-ids' };

  if (preferredDisplayId != null && !ids.includes(Number(preferredDisplayId))) {
    return { ok:false, reason:`display-not-found:${preferredDisplayId};available=[${ids.join(',')}]` };
  }
  return { ok:true, scrcpyBin, adbBin, ids };
}

// ---- display 목록/자동 선택 (scrcpy 2.x: --display-id 사용) ----
function listDisplays() {
  try {
    const out = execFileSync(adbPath(), ['shell','dumpsys','display'], { encoding: 'utf8', maxBuffer: 10*1024*1024 });
    const ids = Array.from(out.matchAll(/mDisplayId=(\d+)/g)).map(m => parseInt(m[1], 10));
    const sizes = Array.from(out.matchAll(/(?:real\s*|)(\d+)x(\d+)/g)).map(m => `${m[1]}x${m[2]}`);
    return (ids.length ? ids : [0]).map((id, i) => ({ id, size: sizes[i] || '' }));
  } catch {
    return [{ id: 0, size: '' }];
  }
}
function autoPickDisplayId(preferred) {
  if (preferred !== undefined && preferred !== null) return Number(preferred);
  const items = listDisplays();
  const nonZero = items.map(x=>x.id).filter(id => id !== 0);
  return nonZero.length ? Math.min(...nonZero) : (items[0]?.id ?? 0);
}

function createWindow() {
  win = new BrowserWindow({
    width: 980, height: 680,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), // CJS preload 권장
      contextIsolation: true,
      nodeIntegration: false,
    }
  });

  // (원인 추적용) 어떤 URL을 실제로 로드할지 동일 로직으로 로그
  const targetUrl = isProd ? APP_URL : NEXT_DEV_URL;
  console.log('[app] packaged=', app.isPackaged, ' NODE_ENV=', process.env.NODE_ENV);
  console.log('[app] loading URL =>', targetUrl);

  // 로드/실패/콘솔/크래시 로깅
  win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
    console.error('[did-fail-load]', { code, desc, url, isMainFrame });
    // 실패시 사용자에게 바로 보이는 간단 안내(원하면 제거)
    const msg = `<h3>페이지 로드 실패</h3><p>code=${code}</p><p>${desc}</p><p>${url}</p>`;
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(msg));
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[render-process-gone]', details);
  });
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    console.log('[renderer]', { level, message, sourceId, line });
  });
  win.webContents.on('did-finish-load', () => {
    console.log('[did-finish-load] page loaded');
  });

  if (!isProd) win.webContents.openDevTools({ mode: 'detach' });

  // 필요 시 Electron UA 대신 일반 Chrome UA로 로드(일부 사이트에서 UA 기반 차단하는 경우)
  const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
  if (isProd) {
    if (!APP_URL) {
      const html = `<html><body style="font-family:sans-serif;padding:24px">
        <h3>APP_URL이 설정되지 않았습니다.</h3>
        <p>빌드 전에 <code>APP_URL=https://your-vercel-domain.vercel.app</code> 환경변수를 지정하세요.</p>
      </body></html>`;
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    } else {
      win.loadURL(APP_URL, { userAgent: ua });
    }
  } else {
    win.loadURL(NEXT_DEV_URL, { userAgent: ua });
  }

  win.on('closed', () => { win = null; });
}

// ---- IPC: 외부 scrcpy 창만 제어 ----
ipcMain.handle('dex:listDisplays', async () => listDisplays());

ipcMain.handle('dex:startExternal', async (_evt, { displayId } = {}) => {
  if (scrcpyProc) return 'already';

  // 사전 점검
  const pre = await ensurePrereqs(displayId);
  if (!pre.ok) {
    console.error('[scrcpy] precheck failed:', pre.reason);
    return `error:${pre.reason}`;
  }

  const id = autoPickDisplayId(displayId);
  const bin = scrcpyPath();
  console.log('[scrcpy] start external', { bin, displayId: id });

  scrcpyProc = spawn(bin, [
    `--display-id=${id}`,
    `--window-title=Samsung DeX`
  ], { stdio: ['ignore','ignore','pipe'] });

  scrcpyProc.stderr?.on('data', d => console.error('[scrcpy]', d.toString()));
  scrcpyProc.on('exit', (code) => {
    console.error('[scrcpy] exited with code', code);
    scrcpyProc = null;
  });

  return 'started';
});

ipcMain.handle('dex:stopExternal', async () => {
  if (scrcpyProc) { scrcpyProc.kill(); scrcpyProc = null; }
  return 'stopped';
});

// (CSP/X-Frame-Options 문제 추적용 임시 훅 — 필요 시만 활성화)
// app.whenReady().then(() => {
//   session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
//     const headers = { ...details.responseHeaders };
//     delete headers['X-Frame-Options'];
//     delete headers['x-frame-options'];
//     // delete headers['Content-Security-Policy']; // 정말 필요할 때만
//     callback({ responseHeaders: headers });
//   });
//   createWindow();
// });

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
