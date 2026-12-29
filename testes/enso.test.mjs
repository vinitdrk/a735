import assert from 'node:assert/strict';
import test from 'node:test';
import { classificar, esperado, porTipoDeAno } from '../robo/enso.mjs';

/** Índice de 2000 a 2003, neutro, com um trecho trocado a partir de um mês. */
const indice = (inicio, valores) => {
  const v = Array(48).fill(0.1);
  valores.forEach((x, i) => (v[inicio + i] = x));
  return { desde: '2000-01', v };
};
const JULHO = 6;

test('o tipo do ano vem do pico, e só vale com 5 trimestres seguidos', () => {
  const tipoDe2000 = (valores) => classificar(indice(JULHO, valores)).get(2000).tipo;
  assert.equal(tipoDe2000([0.5, 0.6, 0.8, 0.9, 0.7, 0.5]), 1);
  assert.equal(tipoDe2000([0.5, 0.8, 1.0, 1.2, 1.4, 0.9]), 2);
  assert.equal(tipoDe2000([0.5, 0.8, 1.0, 1.2, 1.5, 0.9]), 3);
  assert.equal(tipoDe2000([-0.5, -0.8, -1.0, -1.2, -1.6, -0.9]), -3);
  assert.equal(tipoDe2000([-0.5, -0.6, -0.7, -0.8, -0.6]), -1);
  assert.equal(tipoDe2000([0.5, 0.9, 1.6, 0.9]), 0, 'só 4 trimestres');
});

test('o evento conta no ano em que chega ao pico, não no seguinte', () => {
  const anos = classificar(indice(JULHO, [0.6, 0.9, 1.1, 1.3, 1.2, 1.0, 0.8, 0.6, 0.5]));
  assert.deepEqual(
    [...anos].map(([ano, { tipo }]) => [ano, tipo]),
    [
      [2000, 2],
      [2001, 0],
      [2002, 0],
      [2003, 0],
    ],
  );
});

test('a curva esperada acompanha um aquecimento constante até as pontas', () => {
  const linha = Array.from({ length: 200 }, (_, i) => 20 + 0.01 * i);
  esperado(linha, 60).forEach((x, i) => assert.ok(Math.abs(x - linha[i]) < 1e-6));
});

test('o ano vai de julho a junho, sem o aquecimento, e o que está em curso fica à parte', () => {
  const meses = {};
  for (let i = 0; i < 46; i++) {
    const [ano, m] = [2000 + Math.floor(i / 12), i % 12];
    // aquecimento constante, e o dobro da chuva de julho de 2001 a junho de 2002
    meses[`${ano}-${String(m + 1).padStart(2, '0')}`] = [30 + 0.01 * i, 18 + 0.01 * i, i >= 18 && i < 30 ? 200 : 100];
  }
  const r = porTipoDeAno({ meses, normal: Array(12).fill([30, 18, 100]), roni: indice(0, []) });
  assert.deepEqual(
    r.anos.map((a) => [a.ano, a.mm, a.inverno]),
    [
      [2000, 0, 0],
      [2001, 100, 100],
      [2002, 0, 0],
    ],
  );
  assert.ok(r.anos.every((a) => Math.abs(a.max) < 0.01 && Math.abs(a.min) < 0.01));
  assert.deepEqual([r.atual.ano, r.atual.meses, r.ate], [2003, 4, '2003-12']);
});
