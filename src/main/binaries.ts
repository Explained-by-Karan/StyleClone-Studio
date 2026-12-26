import { app } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import https from 'https';
import path from 'path';
import { promisify } from 'util';
import { BinaryInfo, BinaryStatus, DownloadBinariesProgress } from '../shared/types';
import { getBinDir } from './store';

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === 'win32';

function exeName(base: 'yt-dlp' | 'ffmpeg' | 'ffprobe'): string {
  return IS_WIN ? `${base}.exe` : base;
}

function getBundledBinDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'bin');
  }
  return path.join(app.getAppPath(), 'resources', 'bin');
}

async function getVersion(binPath: string, name: 'yt-dlp' | 'ffmpeg' | 'ffprobe'): Promise<string | null> {
  try {
    const args = name === 'yt-dlp' ? ['--version'] : ['-version'];
    const { stdout } = await execFileAsync(binPath, args, { timeout: 8000, windowsHide: true });
    const firstLine = stdout.split(/\r?\n/)[0]?.trim() || '';
    if (name === 'yt-dlp') return firstLine.slice(0, 32);
    const match = firstLine.match(/version\s+([^\s]+)/i);
    return match ? match[1] : firstLine.slice(0, 32);
  } catch {
    return null;
  }
}

async function locateOnPath(name: 'yt-dlp' | 'ffmpeg' | 'ffprobe'): Promise<string | null> {
  try {
    const cmd = IS_WIN ? 'where.exe' : 'which';
    const { stdout } = await execFileAsync(cmd, [exeName(name)], { timeout: 5000, windowsHide: true });
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && fs.existsSync(l));
    return lines[0] || null;
  } catch {
    return null;
  }
}

async function resolveBinary(name: 'yt-dlp' | 'ffmpeg' | 'ffprobe'): Promise<BinaryInfo> {
  const filename = exeName(name);

  // 1. Check bundled resources/bin
  const bundledPath = path.join(getBundledBinDir(), filename);
  if (fs.existsSync(bundledPath)) {
    return {
      name,
      found: true,
      path: bundledPath,
      source: 'bundled',
      version: await getVersion(bundledPath, name),
    };
  }

  // 2. Check %APPDATA%/StyleCloneStudio/bin
  const appDataPath = path.join(getBinDir(), filename);
  if (fs.existsSync(appDataPath)) {
    return {
      name,
      found: true,
      path: appDataPath,
      source: 'appdata',
      version: await getVersion(appDataPath, name),
    };
  }

  // 3. Check system PATH
  const pathHit = await locateOnPath(name);
  if (pathHit) {
    return {
      name,
      found: true,
      path: pathHit,
      source: 'path',
      version: await getVersion(pathHit, name),
    };
  }

  return {
    name,
    found: false,
    path: null,
    source: null,
    version: null,
  };
}

export async function checkBinaries(): Promise<BinaryStatus> {
  const [ytDlp, ffmpeg, ffprobe] = await Promise.all([
    resolveBinary('yt-dlp'),
    resolveBinary('ffmpeg'),
    resolveBinary('ffprobe'),
  ]);

  return {
    ytDlp,
    ffmpeg,
    ffprobe,
    allReady: ytDlp.found && ffmpeg.found && ffprobe.found,
    binDir: getBinDir(),
  };
}

function downloadFile(
  url: string,
  destPath: string,
  onProgress?: (percent: number) => void,
  redirectCount = 0
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) {
      reject(new Error('Too many redirects while downloading binary.'));
      return;
    }

    const req = https.get(
      url,
      { headers: { 'User-Agent': 'StyleClone-Studio/1.0' } },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadFile(nextUrl, destPath, onProgress, redirectCount + 1).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }

        const total = Number(res.headers['content-length'] || 0);
        let received = 0;
        const out = fs.createWriteStream(destPath);

        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (total > 0 && onProgress) {
            onProgress(Math.min(100, Math.round((received / total) * 100)));
          }
        });

        res.pipe(out);
        out.on('finish', () => {
          out.close(() => resolve());
        });
        out.on('error', (err) => {
          fs.unlink(destPath, () => reject(err));
        });
      }
    );

    req.on('error', (err) => {
      reject(err);
    });
  });
}

function findFileRecursive(dir: string, targetName: string): string | null {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
    if (entry.isDirectory()) {
      const hit = findFileRecursive(full, targetName);
      if (hit) return hit;
    }
  }
  return null;
}

export async function downloadMissingBinaries(
  onProgress?: (progress: DownloadBinariesProgress) => void
): Promise<BinaryStatus> {
  const binDir = getBinDir();
  const status = await checkBinaries();

  if (!status.ytDlp.found) {
    onProgress?.({ binary: 'yt-dlp', percent: 0, status: 'Downloading yt-dlp.exe...' });
    const ytUrl = IS_WIN
      ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
      : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
    const dest = path.join(binDir, exeName('yt-dlp'));
    await downloadFile(ytUrl, dest, (percent) => {
      onProgress?.({ binary: 'yt-dlp', percent, status: `Downloading yt-dlp (${percent}%)...` });
    });
    if (!IS_WIN) fs.chmodSync(dest, 0o755);
    onProgress?.({ binary: 'yt-dlp', percent: 100, status: 'yt-dlp ready.' });
  }

  if (!status.ffmpeg.found || !status.ffprobe.found) {
    if (!IS_WIN) {
      throw new Error('Automatic FFmpeg download is Windows-only. Please install ffmpeg via your package manager.');
    }
    onProgress?.({ binary: 'ffmpeg', percent: 0, status: 'Downloading FFmpeg essentials build...' });
    const zipUrl = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
    const zipPath = path.join(binDir, 'ffmpeg-essentials.zip');
    const extractDir = path.join(binDir, '_ffmpeg_extract');

    try {
      await downloadFile(zipUrl, zipPath, (percent) => {
        onProgress?.({ binary: 'ffmpeg', percent, status: `Downloading FFmpeg (${percent}%)...` });
      });

      onProgress?.({ binary: 'ffmpeg', percent: 100, status: 'Extracting ffmpeg.exe and ffprobe.exe...' });
      if (fs.existsSync(extractDir)) {
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
      fs.mkdirSync(extractDir, { recursive: true });

      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
        ],
        { timeout: 180000, windowsHide: true }
      );

      const ffmpegFound = findFileRecursive(extractDir, 'ffmpeg.exe');
      const ffprobeFound = findFileRecursive(extractDir, 'ffprobe.exe');

      if (!ffmpegFound || !ffprobeFound) {
        throw new Error('FFmpeg archive extracted, but ffmpeg.exe / ffprobe.exe were not found inside.');
      }

      fs.copyFileSync(ffmpegFound, path.join(binDir, 'ffmpeg.exe'));
      fs.copyFileSync(ffprobeFound, path.join(binDir, 'ffprobe.exe'));
      onProgress?.({ binary: 'ffmpeg', percent: 100, status: 'FFmpeg & FFprobe ready.' });
    } finally {
      if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
      if (fs.existsSync(extractDir)) fs.rmSync(extractDir, { recursive: true, force: true });
    }
  }

  return checkBinaries();
}

export async function updateYtDlp(
  onProgress?: (progress: DownloadBinariesProgress) => void
): Promise<{ ok: boolean; message: string; binaries: BinaryStatus }> {
  const status = await checkBinaries();
  const binDir = getBinDir();

  // First try in-place `yt-dlp -U` when yt-dlp is present (fast & clean for standalone executables)
  if (status.ytDlp.found && status.ytDlp.path) {
    try {
      onProgress?.({ binary: 'yt-dlp', percent: 35, status: 'Running yt-dlp -U...' });
      const { stdout, stderr } = await execFileAsync(status.ytDlp.path, ['-U'], {
        timeout: 90000,
        windowsHide: true,
      });
      const combined = `${stdout}\n${stderr}`.trim();
      const fresh = await checkBinaries();
      if (!/error|unable to|permission denied|pip/i.test(combined)) {
        const line = combined.split(/\r?\n/).filter(Boolean).pop() || 'yt-dlp is up to date.';
        onProgress?.({ binary: 'yt-dlp', percent: 100, status: line });
        return { ok: true, message: line, binaries: fresh };
      }
    } catch {
      // Fall through to downloading latest binary directly into %APPDATA%/StyleCloneStudio/bin
    }
  }

  // Fallback: download latest yt-dlp.exe from official GitHub releases into appdata bin
  try {
    onProgress?.({ binary: 'yt-dlp', percent: 0, status: 'Downloading latest yt-dlp...' });
    const ytUrl = IS_WIN
      ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
      : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';
    const dest = path.join(binDir, exeName('yt-dlp'));
    await downloadFile(ytUrl, dest, (percent) => {
      onProgress?.({ binary: 'yt-dlp', percent, status: `Downloading latest yt-dlp (${percent}%)...` });
    });
    if (!IS_WIN) fs.chmodSync(dest, 0o755);
    const fresh = await checkBinaries();
    const versionNote = fresh.ytDlp.version ? ` (${fresh.ytDlp.version})` : '';
    onProgress?.({ binary: 'yt-dlp', percent: 100, status: `Updated yt-dlp${versionNote}.` });
    return {
      ok: true,
      message: `Updated yt-dlp to latest${versionNote}.`,
      binaries: fresh,
    };
  } catch (err) {
    const fresh = await checkBinaries();
    return {
      ok: false,
      message: `Failed to update yt-dlp: ${(err as Error).message}`,
      binaries: fresh,
    };
  }
}
