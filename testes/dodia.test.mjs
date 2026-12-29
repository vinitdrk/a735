import assert from 'node:assert/strict';
import test from 'node:test';
import { receitaDoDia } from '../robo/dodia.mjs';
import { comMedicoes, corrigir, situacao } from '../site/js/dodia.js';
import { inicioDoDia } from '../site/js/tempo.js';

/** Curva de um dia: mínima às 6h, máxima às 15h. */
const curvaDe = (min, max) => (h) => {
  const x = h <= 6 ? (6 - h) / 18 : h <= 15 ? (h - 6) / 9 : 1 - (h - 15) / 18;
  return min + (max - min) * x;
};
const HORAS = Array.from({ length: 25 }, (_, h) => h);

test('a situação junta o que foi medido com o resto do dia previsto', () => {
  const curva = HORAS.map(curvaDe(20, 34));
  const horas = HORAS.map((h) => (h >= 1 && h <= 10 ? [curva[h] + 1, curva[h] + 1.2, curva[h] + 0.9] : null));
  const s = situacao(curva, horas, 10);
  assert.ok(Math.abs(s.desvio - 1) < 1e-9);
  assert.ok(Math.abs(s.max.medido - (curva[10] + 1.2)) < 1e-9);
  assert.ok(s.max.esperado > 34 && s.max.esperado < 35, 'o desvio de agora vai sumindo até as 15h');
  assert.ok(Math.abs(s.min.esperado - 20.9) < 1e-9, 'a mínima já passou');
  assert.equal(situacao(curva, horas, 11), null, 'sem a leitura das 11h');
  const furada = horas.map((x, h) => (h > 3 && h < 7 ? null : x));
  assert.equal(situacao(curva, furada, 10), null, 'faltam 3 horas');
});

test('a correção nunca fica aquém do que já foi medido', () => {
  const s = { desvio: -2, max: { medido: 35, esperado: 35 }, min: { medido: 19, esperado: 18.5 } };
  const receita = [
    [-1, 1],
    [0, 1, 0],
  ];
  assert.deepEqual(corrigir('max', 36, s, receita), { v: 35, medido: 35, faixa: [35, 36] });
  assert.deepEqual(corrigir('min', 22, s, receita), { v: 19, medido: 19, faixa: [18, 19] });
  assert.equal(corrigir('min', 22, s, [[0, 0], null]).v, 18.5);
});

test('a receita aprende com o passado e só vale quando ajuda', () => {
  const nd = 300;
  const d0 = 20000;
  let semente = 7;
  const acaso = () => (semente = (semente * 16807) % 2147483647) / 2147483647 - 0.5;
  // a previsão da máxima erra até 2 °C, e o erro só aparece depois que o sol nasce
  const erros = Array.from({ length: nd + 1 }, () => 4 * acaso());
  const curvas = erros.map(() => HORAS.map(curvaDe(20, 34)));
  const lista = [];
  const medido = { max: [], min: [] };
  erros.forEach((erro, d) => {
    const real = HORAS.map((h) => curvaDe(20, h > 6 ? 34 + erro : 34)(h));
    medido.max.push(Math.max(...real));
    medido.min.push(20 + acaso());
    for (let h = 1; h <= (d === nd ? 12 : 24); h++) {
      const min = h === 6 ? medido.min[d] : real[h];
      lista.push([inicioDoDia(d0 + d) + h, [real[h], real[h], min]]);
    }
  });
  const previsto = { max: medido.max.map(() => 34), min: medido.min.map(() => 20) };
  const dodia = receitaDoDia({ curvas, lista, d0, medido, previsto });
  assert.equal(dodia.max[3], null, 'de madrugada não dá para saber da máxima');
  const hoje = comMedicoes(dodia, { max: 34, min: 20 });
  assert.equal(hoje.ate, 12);
  assert.ok(Math.abs(hoje.max.v - medido.max[nd]) < 0.3, `${hoje.max.v} em vez de ${medido.max[nd]}`);
  assert.ok(hoje.max.faixa[0] <= hoje.max.v && hoje.max.v <= hoje.max.faixa[1]);
  assert.equal(comMedicoes({ ...dodia, horas: Array(25).fill(null) }, { max: 34, min: 20 }), null, 'dia sem leituras');
});
