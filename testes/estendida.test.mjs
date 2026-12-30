import assert from 'node:assert/strict';
import test from 'node:test';
import { combinar } from '../robo/combina.mjs';
import { FICA, estender, normalDoDia, somarChuva } from '../robo/estendida.mjs';
import { margens } from '../robo/margem.mjs';
import { deIso } from '../site/js/tempo.js';

const NORMAL = Array.from({ length: 12 }, (_, m) => [30 + m, 20 + m]);

test('o normal anda aos poucos entre o meio de um mês e o do seguinte', () => {
  assert.deepEqual(normalDoDia(NORMAL, deIso('2026-03-15')), [32, 22]);
  const [a, b] = ['2026-03-31', '2026-04-01'].map((d) => normalDoDia(NORMAL, deIso(d))[0]);
  assert.ok(a > 32.4 && b > a && b < 32.6);
  // dezembro (41) e janeiro (30) se encontram na virada do ano, vindo dos dois lados
  const [x, y] = ['2026-12-31', '2027-01-01'].map((d) => normalDoDia(NORMAL, deIso(d))[0]);
  assert.ok(x > y && x < 36 && y > 34.5);
});

/** Três anos em que a máxima vai de 5 abaixo a 5 acima do normal e chove 1 dia em cada 4. */
const plano = Array(12).fill([30, 20]);
const n = 3 * 365;
const medido = {
  max: Float32Array.from({ length: n }, (_, i) => 25 + (i % 11)),
  min: Float32Array.from({ length: n }, (_, i) => 18 + (i % 5)),
  chuva: Float32Array.from({ length: n }, (_, i) => (i % 4 ? 0 : 12)),
};
const base = { medido, d0: deIso('2023-01-01'), normal: plano, primeiro: deIso('2026-01-06') };
const dia = { max: 40, min: 25, chance: 0.85 };

test('quanto mais longe, mais perto do normal, na temperatura e na chuva', () => {
  const linhas = estender({ ...base, dias: Array(7).fill(dia) });
  assert.deepEqual([linhas.length, linhas[0].dia, linhas[6].dia], [7, '2026-01-06', '2026-01-12']);
  linhas.forEach(({ max, min, chuva }, i) => {
    assert.ok(Math.abs(max.v - (30 + 10 * FICA[i])) < 0.06);
    assert.ok(Math.abs(min.v - (20 + 5 * FICA[i])) < 0.06);
    assert.ok(Math.abs(chuva - (25 + 60 * FICA[i])) < 1.5);
  });
  const largura = ({ max }) => max.faixa[1] - max.faixa[0];
  assert.ok(Math.abs(largura(linhas[3]) - 8) < 0.2, 'no 12º dia, a faixa é a da época: de 4 abaixo a 4 acima');
  assert.ok(largura(linhas[0]) < largura(linhas[6]));
});

test('a faixa não fica mais estreita que a do 8º dia', () => {
  const [linha] = estender({ ...base, dias: [dia], piso: { max: [-6, 1] } });
  assert.ok(Math.abs(linha.max.faixa[0] - (linha.max.v - 6)) < 0.11);
  assert.ok(linha.max.faixa[1] > linha.max.v + 3);
});

test('para no primeiro dia em que faltam modelos', () => {
  assert.equal(estender({ ...base, dias: [dia, dia, { max: null, min: null, chance: null }, dia] }).length, 2);
  assert.equal(estender({ ...base, dias: [{ ...dia, chance: null }] })[0].chuva, null);
});

test('os dias distantes usam o viés do 7º dia', () => {
  const nd = 200;
  const real = Float32Array.from({ length: nd }, (_, i) => 30 + (i % 3));
  const nomes = ['a', 'b', 'c', 'd'];
  const F = Array.from({ length: 8 }, () => Object.fromEntries(nomes.map((m) => [m, real.map((x) => x + 4)])));
  const tempo = { chuva: 0, sol: 200, orvalho: 12, vento: 8 };
  const previsto = (x) => ({ max: Object.fromEntries(nomes.map((m) => [m, x])), min: {}, tempo });
  const { longe } = combinar({
    d0: deIso('2024-01-01'),
    nd,
    F: { max: F, min: F },
    tempo: Array.from({ length: 8 }, () => Array(nd).fill(tempo)),
    est: { max: real, min: real },
    era: null,
    hoje: nd,
    prox: Array(8).fill(previsto(35)),
    longe: [previsto(35), previsto(36), { max: { a: 35 }, min: {}, tempo }],
    emitidas: { max: {}, min: {} },
  });
  assert.ok(Math.abs(longe[0].max - 31.5) < 0.7, `${longe[0].max}`);
  assert.ok(Math.abs(longe[1].max - longe[0].max - 1) < 0.4);
  assert.equal(longe[2].max, null, 'um modelo só não basta');
});

test('a soma da chuva fica no meio do caminho entre os modelos e o normal', () => {
  const normal = Array(12).fill([30, 20, 152]); // 5 mm por dia
  const primeiro = deIso('2026-01-06');
  const dia = { a: 10, b: 20, c: 0, d: null };
  assert.deepEqual(somarChuva({ porDia: Array(6).fill(dia), primeiro, normal }), { mm: 45, normal: 30, dias: 6 });
  assert.equal(somarChuva({ porDia: [dia, { a: 1, b: 2 }], primeiro, normal }), null, 'dois modelos não bastam');
  assert.equal(somarChuva({ porDia: [], primeiro, normal }), null);
});

test('na mínima, a faixa acompanha a época do ano', () => {
  const n = 3 * 365 + 180;
  // erro grande no primeiro semestre e pequeno no segundo; o dia previsto cai no meio do ano, logo depois do último
  const erros = Array.from({ length: n }, (_, d) => (d % 2 ? 1 : -1) * (d % 365 < 180 ? 3 : 1));
  const iguais = Array(n).fill(1);
  const largura = (dias, porEpoca) => {
    const [lo, hi] = margens(erros.slice(0, dias), iguais.slice(0, dias), porEpoca)(1);
    return hi - lo;
  };
  assert.ok(largura(3 * 365 + 90, true) > 1.4 * largura(2 * 365 + 270, true));
});
