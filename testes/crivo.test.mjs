import assert from 'node:assert/strict';
import test from 'node:test';
import { crivo } from '../robo/crivo.mjs';

test('um valor impossível derruba o dia inteiro do modelo', () => {
  assert.equal(crivo('temperature_2m', [25, null, -56.5, 24]), null);
  assert.equal(crivo('wind_gusts_10m', [30, 209]), null);
  assert.equal(crivo('shortwave_radiation', [0, 900, 2292]), null);
});

test('valores normais passam, e o zero arredondado para baixo volta a ser zero', () => {
  assert.deepEqual(crivo('temperature_2m', [2, null, 45.5]), [2, null, 45.5]);
  assert.deepEqual(crivo('precipitation', [-0.02, null, 64]), [0, null, 64]);
});
