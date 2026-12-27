import test from 'node:test';
import assert from 'node:assert/strict';
import { avaliar, metricas, semVies, viesPorHora } from '../site/js/contas.js';

const f = (...x) => Float64Array.from(x);
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} deveria ser ${b}`);
const C = { tolerancia: 2, dia: 'max' };

test('métricas conferidas à mão', () => {
  const q = metricas(f(10, 12, 9, 30), f(11, 10, 9, 25), f(9, 10, 13, 25), [0, 1, 2, 3], C);
  perto(q.mae, (1 + 2 + 0 + 5) / 4);
  perto(q.rmse, Math.sqrt((1 + 4 + 0 + 25) / 4));
  perto(q.vies, (-1 + 2 + 0 + 5) / 4);
  perto(q.hit, 75);
  assert.equal(q.pior, 5);
  perto(q.ganho, (1 - 2 / 1.5) * 100); // a persistência errou 1,5 em média
});

test('chuva: detecção e alarme falso', () => {
  const q = metricas(f(5, 0, 2, 3), f(4, 6, 0, 1), f(0, 0, 0, 0), [0, 1, 2, 3], { tolerancia: 5, dia: 'soma', chuva: true });
  perto(q.pod, (2 / 3) * 100);
  perto(q.far, (1 / 3) * 100);
});

test('a correção de viés não usa dias que ainda não eram conhecidos', () => {
  const dias = 40;
  const O = new Float64Array(dias).fill(20);
  const P = new Float64Array(dias).fill(22); // erra sempre +2
  const corrigida = semVies(P, O, 1, 3);
  assert.ok(Number.isNaN(corrigida[9]), 'com 3 dias de antecedência, no dia 9 só há 6 erros conhecidos');
  perto(corrigida[10], 20);
  // mudar o medido dos últimos 3 dias não pode mudar a previsão de hoje
  const outro = O.slice();
  outro.fill(-50, dias - 4);
  assert.equal(semVies(P, outro, 1, 3)[dias - 1], corrigida[dias - 1]);
});

test('a correção respeita os valores possíveis e a hora do dia', () => {
  const O = new Float64Array(24 * 20).fill(0);
  const P = Float64Array.from({ length: 24 * 20 }, (_, i) => (i % 24 === 5 ? 3 : 1));
  const s = semVies(P, O, 24, 0, [0, Infinity]);
  perto(s[24 * 19 + 5], 0);
  const Q = P.slice();
  Q[24 * 19 + 5] = 1; // com viés de +3, daria −2
  assert.equal(semVies(Q, O, 24, 0, [0, Infinity])[24 * 19 + 5], 0);
});

test('todos os modelos completos são medidos nos mesmos horários; o incompleto fica no fim', () => {
  const n = 10;
  const O = new Float64Array(n).fill(20);
  const R = new Float64Array(n).fill(23);
  const bom = new Float64Array(n).fill(21);
  const ruim = new Float64Array(n).fill(22);
  bom[0] = NaN;
  const novato = new Float64Array(n).fill(NaN);
  novato[9] = 20;
  const modelo = (id) => ({ id, nome: id });
  const previsoes = [
    { modelo: modelo('ruim'), P: ruim },
    { modelo: modelo('novato'), P: novato },
    { modelo: modelo('bom'), P: bom },
  ];
  const { linhas, indices } = avaliar({ c: C, O, R, previsoes });
  assert.deepEqual(
    linhas.map((l) => l.modelo.id),
    ['bom', 'ruim', 'pers', 'novato'],
  );
  assert.equal(indices.length, 9);
  assert.ok(linhas.every((l) => l.parcial === (l.modelo.id === 'novato')));
  assert.equal(linhas[1].q.n, 9);
});

test('modelo que começou no meio do período não encurta a amostra dos outros', () => {
  const n = 100;
  const O = new Float64Array(n).fill(20);
  const desde = (inicio) => Float64Array.from({ length: n }, (_, i) => (i < inicio ? NaN : 21));
  const ranking = (inicio) => {
    const previsoes = [
      { modelo: { id: 'antigo' }, P: desde(0) },
      { modelo: { id: 'recente' }, P: desde(inicio) },
    ];
    const { linhas, indices } = avaliar({ c: C, O, R: O, previsoes });
    return [indices.length, linhas.find((l) => l.modelo.id === 'recente').parcial];
  };
  assert.deepEqual(ranking(15), [100, true]);
  assert.deepEqual(ranking(5), [95, false], 'um pouco de atraso não importa');
});

test('sem previsão ou sem medição não há ranking', () => {
  const vazio = new Float64Array(5).fill(NaN);
  assert.deepEqual(avaliar({ c: C, O: vazio, R: vazio, previsoes: [{ modelo: { id: 'x' }, P: f(1, 2, 3, 4, 5) }] }), {
    linhas: [],
    indices: [],
  });
  assert.deepEqual(avaliar({ c: C, O: vazio, R: vazio, previsoes: [] }), { linhas: [], indices: [] });
});

test('viés por hora do dia', () => {
  const v = viesPorHora(f(1, 2, 3, NaN), f(0, 0, 0, 0), (i) => i % 2);
  perto(v[0], 2);
  perto(v[1], 2);
  assert.ok(Number.isNaN(v[2]));
});
