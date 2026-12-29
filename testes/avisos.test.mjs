import assert from 'node:assert/strict';
import test from 'node:test';
import { avisos } from '../robo/avisos.mjs';

const ND = 400;
const NORMAL = [32, 20];
const modelos = (valores) => Object.fromEntries(valores.map((x, i) => [`m${i}`, x]));
const comum = { max: 32, min: 20, normal: NORMAL, mm: modelos([0, 0, 0, 0, 0, 0]), umidade: modelos([50, 50, 50, 50]) };
comum.rajada = modelos([20, 20, 20]);

/** Avisos de uma rodada em que só mudam os dias dados. No passado, nada de anormal foi previsto nem aconteceu. */
function rodar(dias, medidos = {}) {
  const cheio = (x) => new Float32Array(ND).fill(x);
  const real = { max: cheio(32), min: cheio(20), umidade: cheio(50), forte: Array(ND).fill(false) };
  Object.assign(real, { temporal: Array(ND).fill(false), normal: () => NORMAL });
  for (const [k, max] of Object.entries(medidos)) real.max[ND + +k] = max;
  const passado = (u, k) => (k < 0 ? { max: real.max[u + k], min: 20, normal: NORMAL } : comum);
  const dia = (k) => (k < 0 ? passado(ND, k) : { ...comum, maximas: [32, 32], ...dias[k] });
  return avisos({ dia, passado, real, nd: ND });
}
const so = (lista, tipo) => lista.filter((a) => a.tipo === tipo);

test('semana comum não tem aviso', () => assert.deepEqual(rodar({}), []));

test('calor junta os dias seguidos, conta os já medidos e quantos modelos concordam', () => {
  const quente = (max) => ({ max, maximas: [38, 37, 36] });
  const lista = rodar({ 0: quente(37), 1: quente(39), 2: quente(38) }, { '-1': 38, '-2': 37.5, '-3': 33 });
  const [calor] = so(lista, 'calor');
  assert.deepEqual([calor.de, calor.ate, calor.pico, calor.seguidos], [0, 2, 1, 5]);
  assert.deepEqual([calor.quantos, calor.total], [2, 3]);
  assert.equal(so(lista, 'subida').length, 0, 'a subida já está dita no calor');
});

test('chuva forte precisa de um terço dos modelos', () => {
  assert.equal(so(rodar({ 3: { mm: modelos([60, 0, 0, 0, 0, 0]) } }), 'chuva').length, 0);
  const [chuva] = so(rodar({ 3: { mm: modelos([60, 25, 0, 0, 0, 0]) } }), 'chuva');
  assert.deepEqual([chuva.de, chuva.quantos, chuva.total, chuva.valor], [3, 2, 6, 60]);
});

test('queda compara com dois dias antes, medidos se já passaram', () => {
  const [queda] = so(rodar({ 0: { max: 27 }, 1: { max: 27 }, 2: { max: 27 } }, { '-1': 34, '-2': 34 }), 'queda');
  assert.deepEqual([queda.de, queda.ate, queda.valor], [0, 1, -7]);
});

test('geada avisa a partir de 5 °C', () => {
  assert.equal(so(rodar({ 1: { min: 5.4 } }), 'geada').length, 0);
  const [geada] = so(rodar({ 1: { min: 4.6 }, 2: { min: 3.1 } }), 'geada');
  assert.deepEqual([geada.de, geada.ate, geada.pico, geada.valor], [1, 2, 2, 3.1]);
});

test('temporal pede chuva e rajada; rajada sozinha não basta', () => {
  const rajada = modelos([45, 50, 42]);
  assert.equal(so(rodar({ 2: { rajada } }), 'temporal').length, 0);
  assert.equal(so(rodar({ 2: { rajada, mm: modelos([5, 5, 5, 0, 0, 0]) } }), 'temporal').length, 1);
});

test('falta de modelos não vira aviso nem erro', () =>
  assert.deepEqual(rodar({ 4: { max: null, min: null, mm: {}, umidade: {}, rajada: {} } }), []));

test('nível: do amarelo ao roxo, pelo pior dia do aviso', () => {
  const nivel = (tipo, dias, medidos) => so(rodar(dias, medidos), tipo)[0].nivel;
  const calor = (max) => nivel('calor', { 1: { max: 37.2 }, 2: { max } });
  assert.deepEqual([37.1, 38, 39.5, 40].map(calor), [1, 2, 3, 4]);
  assert.deepEqual(
    [5, 3, 2, 0].map((min) => nivel('geada', { 1: { min } })),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    [20, 15, 12, 9].map((x) => nivel('seco', { 1: { umidade: modelos([x, x, x, x]) } })),
    [1, 2, 3, 4],
  );
  assert.equal(nivel('subida', { 4: { max: 32 }, 2: { max: 15 }, 3: { max: 32 } }), 2, 'mudança brusca não passa de laranja');
});

test('nível da chuva: conta os modelos que chegam ao limite da cor', () => {
  const [a, b] = [
    so(rodar({ 1: { mm: modelos([90, 35, 25, 0, 0, 0]) } }), 'chuva')[0],
    so(rodar({ 1: { mm: modelos([90, 82, 0, 0, 0, 0]) } }), 'chuva')[0],
  ];
  assert.deepEqual([a.nivel, a.limite, a.quantos, a.total], [2, 30, 2, 6]);
  assert.deepEqual([b.nivel, b.limite, b.quantos], [4, 80, 2]);
});

test('calor que dura sobe de cor: laranja com 3 dias seguidos, vermelho com 6, contando os medidos', () => {
  const calor = (n, medidos) =>
    so(rodar(Object.fromEntries(Array.from({ length: n }, (_, k) => [k, { max: 37.3 }])), medidos), 'calor')[0].nivel;
  assert.deepEqual(
    [1, 2, 3, 5, 6].map((n) => calor(n)),
    [1, 1, 2, 2, 3],
  );
  assert.equal(calor(4, { '-1': 38, '-2': 38 }), 3);
});

test('nível não arredonda: 6,9 °C acima do normal ainda é laranja', () => {
  assert.equal(so(rodar({ 1: { max: 38.9 } }), 'calor')[0].nivel, 2);
});

test('o aviso mais grave vem primeiro', () => {
  const lista = rodar({ 0: { max: 37.2 }, 5: { min: 1.5 } });
  const niveis = lista.map((a) => a.nivel);
  assert.equal(niveis[0], 4);
  assert.deepEqual(
    niveis,
    [...niveis].sort((a, b) => b - a),
  );
});

test('chuva em vários dias vira um aviso só, com o dia seco no meio', () => {
  const todos = (x) => ({ mm: modelos([x, x, x, x, x, x]) });
  const lista = rodar({ 0: todos(40), 1: todos(20), 3: todos(30) });
  assert.deepEqual(
    lista.map((a) => a.tipo),
    ['acumulado'],
  );
  const [a] = lista;
  assert.deepEqual([a.de, a.ate, a.pico, a.valor, a.nivel, a.limite, a.quantos], [0, 3, 0, 90, 2, 80, 6]);
  assert.deepEqual(a.numDia, { quantos: 6, total: 6, limite: 30 });
});

test('soma fraca ou de um dia só não vira acumulado', () => {
  const todos = (x) => ({ mm: modelos([x, x, x, x, x, x]) });
  assert.equal(so(rodar({ 1: todos(15), 2: todos(15), 3: todos(15) }), 'acumulado').length, 0);
  const umDia = rodar({ 2: todos(70), 4: todos(3) });
  assert.deepEqual(
    umDia.map((a) => [a.tipo, a.de, a.ate, a.nivel]),
    [['chuva', 2, 2, 3]],
  );
  const dias = rodar({ 1: todos(18), 2: todos(18), 3: todos(18), 7: todos(25) });
  assert.deepEqual(
    dias.map((a) => [a.tipo, a.de, a.ate, a.nivel]),
    [
      ['acumulado', 1, 3, 1],
      ['chuva', 7, 7, 1],
    ],
  );
});
