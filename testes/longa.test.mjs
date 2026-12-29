import assert from 'node:assert/strict';
import test from 'node:test';
import { frentes, mapear, reta } from '../robo/longa.mjs';

test('o ajuste leva o valor do ERA5 à mesma posição na distribuição da estação', () => {
  // a estação varia o dobro do ERA5 em torno de 30
  const pares = Array.from({ length: 1200 }, (_, i) => [i % 12, 30 + ((i % 101) - 50) / 10, 30 + ((i % 101) - 50) / 5]);
  const f = mapear(pares);
  assert.ok(Math.abs(f(5, 30) - 30) < 0.05);
  assert.ok(Math.abs(f(5, 33) - 36) < 0.1);
  assert.ok(Math.abs(f(5, 40) - 45) < 0.3, 'além do que já se viu, soma a diferença da ponta');
});

test('frente fria: o vento vira para sul, esfria e a pressão sobe', () => {
  const calmo = { med: 25, p: 965, v: -5 };
  const dias = (mudar) => Array.from({ length: 12 }, (_, dia) => ({ dia: dia - 8000, ...calmo, ...mudar[dia] }));
  assert.deepEqual(frentes(dias({ 5: { v: 6, med: 21, p: 968 }, 6: { v: 7, med: 18, p: 970 } })), [5 - 8000]);
  assert.deepEqual(frentes(dias({ 5: { v: 6, med: 25, p: 968 } })), [], 'sem esfriar não é');
  assert.deepEqual(frentes(dias({ 5: { v: 6, med: 21 } })), [], 'sem a pressão subir não é');
  assert.deepEqual(frentes(dias({ 5: { med: 21, p: 968 } })), [], 'sem virar o vento não é');
});

test('a reta acha a inclinação e diz a margem dela', () => {
  const anos = Array.from({ length: 40 }, (_, i) => 1986 + i);
  const r = reta(
    anos,
    anos.map((a, i) => 0.04 * (a - 1986) + (i % 2 ? 0.2 : -0.2)),
  );
  assert.ok(Math.abs(r.b - 0.04) < 0.002);
  assert.ok(r.erro > 0.002 && r.erro < 0.01);
  assert.ok(Math.abs(r.em(2035) - 1.96) < 0.1);
});
