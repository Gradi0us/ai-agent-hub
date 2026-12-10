// Vigil: Claude Code statusLine bridge. Claude Code pipes a JSON document on stdin;
// we keep only the official rate_limits block (no tokens, no network) for the extension to read.
const fs = require('fs');
const os = require('os');
const path = require('path');

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { raw += chunk; });
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw || '{}');
    // keep the last raw input for diagnosis (no secrets expected; Claude passes session metadata)
    fs.mkdirSync(path.join(os.homedir(), '.vigil'), { recursive: true });
    fs.writeFileSync(path.join(os.homedir(), '.vigil', 'statusline-last-input.json'), raw);
    const limits = input.rate_limits;
    if (limits && typeof limits === 'object') {
      const dir = path.join(os.homedir(), '.vigil');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'claude-quota.json');
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ updatedAt: Date.now(), rate_limits: limits }));
      fs.renameSync(tmp, file);
    }
  } catch { /* never break the status line */ }
  process.stdout.write('');
});
