import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawn, execFileSync } from 'child_process';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let win = null;
let scrcpyProc = null;

// ✅ 온라인/오프라인 모드
const isProd = process.env.NODE_ENV === 'production';
const NEXT_DEV_URL = process.env.NEXT_DEV_URL || 'http://localhost:3000';
const APP_URL = process.env.APP_URL || 'https://jjanglove-dex.vercel.app'; // ✅ Vercel 배포 URL을 여기 넣음(예: https://mydex.vercel.app)

function findExec(cands, fallback) {
  for (const c of cands) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch {}
  }
  return fallback;
}
const scrcpyPath = () => findExec(['/opt/homebrew/bin/scrcpy','/usr/local/bin/scrcpy','scrcpy'],'scrcpy');
const adbPath    = () => findExec(['/opt/homebrew/bin/adb','/usr/local/bin/adb','adb'],'adb');

function createWindow() {
  win = new BrowserWindow({
    width: 980, height: 680,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    }
  });

  // ✅ 프로덕션: Vercel URL 로드 / 개발: 로컬 Next dev 로드
  if (isProd) {
    if (APP_URL) {
      win.loadURL(APP_URL);
    } else {
      // 안전장치: APP_URL 누락 시 간단한 안내 화면 표시
      const html = `<html><body style="font-family:sans-serif;padding:24px">
      <h3>APP_URL이 설정되지 않았습니다.</h3>
      <p>빌드 전에 <code>APP_URL=https://your-vercel-domain.vercel.app</code> 환경변수를 지정하세요.</p>
      </body></html>`;
      win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    }
  } else {
    win.loadURL(NEXT_DEV_URL);
  }

  win.on('closed', () => { win = null; });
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

// ---- IPC: 외부 scrcpy 창만 제어 ----
ipcMain.handle('dex:listDisplays', async () => listDisplays());

ipcMain.handle('dex:startExternal', async (_evt, { displayId } = {}) => {
  if (scrcpyProc) return 'already';
  const id = autoPickDisplayId(displayId);
  console.log('[scrcpy] start external, display-id=', id);
  scrcpyProc = spawn(scrcpyPath(), [
    `--display-id=${id}`,
    `--window-title=Samsung DeX`
  ], { stdio: ['ignore','ignore','pipe'] });
  scrcpyProc.stderr?.on('data', d => console.error('[scrcpy]', d.toString()));
  scrcpyProc.on('exit', () => { scrcpyProc = null; });
  return 'started';
});

ipcMain.handle('dex:stopExternal', async () => {
  if (scrcpyProc) { scrcpyProc.kill(); scrcpyProc = null; }
  return 'stopped';
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
