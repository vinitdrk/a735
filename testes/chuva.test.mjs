import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrar, choveu } from '../robo/chuva.mjs';

test('o pluviômetro vem primeiro; sem ele, o ERA5 com limite próprio', () => {
  assert.deepEqual(choveu([0.8, 1, NaN, NaN, NaN], [9, 0, 1.5, 2, NaN]), [0, 1, 0, 1, NaN]);
});

test('a chance é a frequência com que choveu em dias parecidos', () => {
  // um terço dos dias em cada caso; chove em 5%, 40% e 90% deles
  const casos = [
    [{ chuva: 0, mm: 0 }, 0.05],
    [{ chuva: 0.5, mm: 2 }, 0.4],
    [{ chuva: 1, mm: 12 }, 0.9],
  ];
  const dias = [];
  const real = [];
  for (let i = 0; i < 900; i++) {
    const [dia, chance] = casos[i % 3];
    dias.push(dia);
    real.push((Math.floor(i / 3) % 20) / 20 < chance ? 1 : 0);
  }
  dias.push({ chuva: NaN, mm: NaN });
  real.push(1);
  const prever = calibrar(dias, real);
  for (const [dia, chance] of casos) assert.ok(Math.abs(prever(dia) - chance) < 0.06, `${prever(dia)} em vez de ${chance}`);
  assert.equal(prever({ chuva: NaN, mm: 1 }), null);
  assert.equal(calibrar(dias.slice(0, 100), real)(dias[0]), null, 'com poucos dias não arrisca');
});
