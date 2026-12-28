import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const js = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const fragments = runInNewContext('(' + js.slice(js.indexOf('function maskFragments('), js.indexOf('function updateDrag(')) + ')');
const layout = [0,1,2].map(imgIdx => ({
  imgIdx, w: 640, scaledH: 1000, destY: 800 * imgIdx, takeH: 800, cropTopPx: 100,
  img: { cropTop: 10, cropBottom: 10 }
}));
const draw = (startY,y) => fragments(layout, { startX: 200, startY }, { x: 400, y });

test('seam drag includes even a one-pixel tail, in either direction', () => {
  const parts = draw(420, 801);
  assert.deepEqual(parts, draw(801, 420));
  assert.equal(parts[0].y + parts[0].h, 0.9);
  assert.equal(parts[1].y, 0.1);
  assert.ok(Math.abs(parts[1].h - 0.001) < 1e-9);
  assert.equal(parts[2], null);
});

test('several cropped images share one horizontal span and meet at visible edges', () => {
  const parts = draw(300, 1890);
  assert.ok(parts.every(b => b.x === 200 / 640 && b.w === 200 / 640));
  assert.equal(parts[1].h, 0.8);
  assert.equal(parts[2].y, 0.1);
  assert.equal(draw(300, 800)[1], null);
  assert.ok(draw(800, 800).every(b => b === null));
});

test('fractional source crops stay covered after output resizing', () => {
  const cropped = layout.map(s => ({ ...s, img: { cropTop: 9.96, cropBottom: 9.96 } }));
  const [a,b] = fragments(cropped, { startX: 200, startY: 780 }, { x: 260, y: 820 });
  assert.ok(a.y + a.h >= 0.9004 && b.y <= 0.0996 + Number.EPSILON);
});

test('fixed offline smoke URL remains a URL, including spaces and CJK paths', () => {
  const source = readFileSync(new URL('smoke.mjs', import.meta.url), 'utf8');
  assert.match(source, /page\.goto\(offlinePath\.href/);
  assert.doesNotMatch(source, /pathToFileURL\(offlinePath\)/);
});
