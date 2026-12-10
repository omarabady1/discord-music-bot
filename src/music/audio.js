import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { logError } from '../logger.js';
import { ffmpegPath } from '../paths.js';

const PCM_BYTES_PER_SECOND = 48_000 * 2 * 2;
const BUFFER_HIGH_WATER_MARK = 1024 * 1024;
const START_PREBUFFER_BYTES = PCM_BYTES_PER_SECOND / 2;
const SEEK_PREBUFFER_BYTES = PCM_BYTES_PER_SECOND;

function formatHeaders(headers) {
  if (!headers) return null;
  const entries = Object.entries(headers).filter(
    ([key, value]) => key && value,
  );
  if (entries.length === 0) return null;
  return `${entries.map(([key, value]) => `${key}: ${value}`).join('\r\n')}\r\n`;
}

export function createPcmStream({ url, headers, seekMs = 0 }) {
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '5',
    '-rw_timeout',
    '15000000',
  ];

  const headerBlock = formatHeaders(headers);
  if (headerBlock) args.push('-headers', headerBlock);
  if (seekMs > 0) args.push('-ss', (seekMs / 1000).toFixed(3));

  args.push(
    '-i',
    url,
    '-vn',
    '-sn',
    '-dn',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-f',
    's16le',
    'pipe:1',
  );

  const ffmpegProcess = spawn(ffmpegPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const output = new PassThrough({ highWaterMark: BUFFER_HIGH_WATER_MARK });
  const prebufferBytes =
    seekMs > 0 ? SEEK_PREBUFFER_BYTES : START_PREBUFFER_BYTES;

  let stderr = '';
  let killed = false;
  let flushed = false;
  let pending = [];
  let pendingBytes = 0;

  const flush = () => {
    if (flushed) return;
    flushed = true;
    ffmpegProcess.stdout.off('data', onPrebufferData);
    ffmpegProcess.stdout.off('end', onPrebufferEnd);
    if (killed || output.destroyed) {
      pending = [];
      return;
    }
    for (const chunk of pending) output.write(chunk);
    pending = [];
    ffmpegProcess.stdout.pipe(output);
  };

  const onPrebufferData = (chunk) => {
    if (killed) return;
    pending.push(chunk);
    pendingBytes += chunk.length;
    if (pendingBytes >= prebufferBytes) flush();
  };

  const onPrebufferEnd = () => {
    if (flushed) return;
    flushed = true;
    ffmpegProcess.stdout.off('data', onPrebufferData);
    if (killed || output.destroyed) {
      pending = [];
      return;
    }
    for (const chunk of pending) output.write(chunk);
    pending = [];
    output.end();
  };

  ffmpegProcess.stdout.on('data', onPrebufferData);
  ffmpegProcess.stdout.once('end', onPrebufferEnd);

  ffmpegProcess.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-4000);
  });

  ffmpegProcess.stdout.on('error', () => {});
  output.on('error', () => {});

  ffmpegProcess.on('error', (error) => {
    logError('ffmpeg failed to start:', error);
    pending = [];
    ffmpegProcess.stdout.destroy();
    output.destroy();
  });

  ffmpegProcess.on('close', (code) => {
    if (code && !killed) {
      logError(`ffmpeg exited with code ${code}:`, stderr.trim());
    }
    if (!flushed && !killed && !output.destroyed) {
      flushed = true;
      ffmpegProcess.stdout.off('data', onPrebufferData);
      ffmpegProcess.stdout.off('end', onPrebufferEnd);
      for (const chunk of pending) output.write(chunk);
      pending = [];
      output.end();
    }
  });

  const kill = () => {
    if (killed) return;
    killed = true;
    pending = [];
    ffmpegProcess.stdout.off('data', onPrebufferData);
    ffmpegProcess.stdout.off('end', onPrebufferEnd);
    ffmpegProcess.stdout.unpipe(output);
    ffmpegProcess.stdout.destroy();
    output.destroy();
    if (ffmpegProcess.exitCode == null) ffmpegProcess.kill('SIGKILL');
  };

  return { stream: output, process: ffmpegProcess, kill };
}
