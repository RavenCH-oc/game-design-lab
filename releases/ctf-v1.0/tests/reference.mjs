import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

// 在未修改的 9c01c65 執行原 ctf:release，保存當時的獨立模組。僅用於差異測試。
const bytes = gunzipSync(readFileSync(new URL('./reference-9c01c65.mjs.gz', import.meta.url)));
assert.equal(createHash('sha256').update(bytes).digest('hex'),
  '435527486489e332b136d4304ee5ac4ed6227ffb50ebfa10c08bbf597c57a2c5');
export const reference = await import('data:text/javascript;base64,' + bytes.toString('base64'));
