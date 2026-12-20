// 單層小型網路，每個合法候選共用一組打分參數。先按地圖分組，再以選項間的交叉熵更新。
import { readFileSync, writeFileSync } from 'node:fs';
const [source, output, split, hidden = '12', epochs = '10'] = process.argv.slice(2);
const buf = readFileSync(source);
const data = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
const d = data[3], h = +hidden;
const train = [], test = [];
for (let i = 0; i < data.length; i += 4 + data[i+1] * d) (data[i] < +split ? train : test).push(i);
console.log({ d, h, train: train.length, test: test.length });
let seed = 1729;
function random() {
  seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
  return seed / 4294967296;
}
const vec = n => new Float64Array(n);
const w = vec(h*(d+1)).map(() => (random()-0.5)*Math.sqrt(8/d));
const grad = vec(w.length), m = vec(w.length), v = vec(w.length);
const pre = vec(32*h), logits = vec(32);
let steps = 0;
function update() {
  steps++;
  const lr = 0.007 * Math.sqrt(1-0.999 ** steps) / (1-0.9 ** steps);
  for (let i = 0; i < w.length; i++) {
    m[i] = 0.9*m[i] + 0.1*grad[i];
    v[i] = 0.999*v[i] + 0.001*grad[i]*grad[i];
    w[i] -= lr * m[i] / (Math.sqrt(v[i]) + 1e-8);
    grad[i] = 0;
  }
}
function run(examples, learn) {
  let right = 0, loss = 0, k = 0, chance = 0;
  for (const at of examples) {
    const count = data[at+1], y = data[at+2];
    let best = 0;
    for (let i = 0; i < count; i++) {
      const off = at + 4 + d*i;
      let z = 0;
      for (let j = 0; j < h; j++) {
        let a = 0;
        for (let l = 0; l < d; l++) a += w[j*d+l]*data[off+l];
        pre[i*h+j] = a;
        z += w[h*d+j]*(a > 0 ? a : 0.05*a);
      }
      logits[i] = z;
      if (z > logits[best]) best = i;
    }
    right += Number(best === y);
    chance += 1/count;
    let sum = 0;
    const cap = logits[best];
    for (let i = 0; i < count; i++) sum += logits[i] = Math.exp(logits[i] - cap);
    loss -= Math.log(logits[y] / sum);
    if (!learn) continue;
    for (let i = 0; i < count; i++) {
      const off = at + 4 + d*i;
      const error = logits[i]/sum - Number(i===y);
      for (let j = 0; j < h; j++) {
        const a = pre[i*h+j];
        const delta = (a > 0 ? 1 : 0.05) * error;
        grad[h*d+j] += delta * a;
        const b = delta * w[h*d+j];
        for (let l = 0; l < d; l++) grad[j*d+l] += b * data[off+l];
      }
    }
    if (++k % 128 === 0) update();
  }
  if (learn && k % 128) update();
  return [loss, right, chance].map(v => (v / examples.length).toFixed(5));
}
let best = Infinity;
for (let epoch = 1; epoch <= +epochs; epoch++) {
  for (let i = train.length-1; i > 0; i--) {
    const j = Math.floor(random() * (i+1));
    [train[i],train[j]] = [train[j],train[i]];
  }
  const fit = run(train, true), valid = run(test, false);
  console.log(epoch, fit, valid);
  if (+valid[0] < best) {
    best = +valid[0];
    const weights = Array.from(w, v => Number(v.toFixed(5)));
    writeFileSync(output, JSON.stringify({ d, h, epoch, fit, valid, weights })+'\n');
  }
}
