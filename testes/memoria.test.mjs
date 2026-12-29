import assert from 'node:assert/strict';
import test from 'node:test';
import { margens } from '../robo/margem.mjs';
import { ATRASO_ERA, MEMORIA, chegadas, lembrar } from '../robo/memoria.mjs';

test('o que a estação mediu conta no dia seguinte; o ERA5, depois de 6 dias', () => {
  const chegam = chegadas([20, NaN, 22, NaN], [0, 21, 0, NaN], 10);
  assert.deepEqual(chegam[1], [0]);
  assert.deepEqual(chegam[3], [2]);
  assert.deepEqual(chegam[1 + ATRASO_ERA], [1]);
  assert.equal(chegam.flat().length, 3, 'dia sem nenhum dos dois nunca chega');
});

test('a memória é uma média em que os dias recentes valem mais', () => {
  const valores = [1, 5, NaN, 3];
  const chegam = chegadas([0, 0, 0, 0], null, 4);
  const { media, dias } = lembrar(valores, chegam);
  assert.ok(Number.isNaN(media[0]));
  assert.equal(media[1], 1);
  const pesos = [MEMORIA ** 3, MEMORIA ** 2, 0, 1];
  const esperada = (pesos[0] * 1 + pesos[1] * 5 + 3) / (pesos[0] + pesos[1] + 1);
  assert.ok(Math.abs(media[4] - esperada) < 1e-12);
  assert.deepEqual([...dias], [0, 1, 2, 2, 3]);
});

test('a faixa cobre 8 de cada 10 dias, com os modelos de acordo ou não', () => {
  const N = 365;
  const desacordos = Array.from({ length: N }, (_, d) => 0.5 + (d % 10) / 5);
  // erros de −1 a 1, espalhados por igual, do tamanho do desacordo
  const erros = desacordos.map((x, d) => (((d * 37) % 101) / 50 - 1) * x);
  const faixa = margens(erros, desacordos);
  for (const [de, ate] of [
    [0, 1],
    [1.8, 3],
  ]) {
    const dias = desacordos.map((x, d) => [x, erros[d]]).filter(([x]) => x >= de && x < ate);
    const dentro = dias.filter(([x, e]) => e >= faixa(x)[0] && e <= faixa(x)[1]).length / dias.length;
    assert.ok(Math.abs(dentro - 0.8) < 0.08, `${dentro} com desacordo de ${de} a ${ate}`);
  }
  const largura = (x) => faixa(x)[1] - faixa(x)[0];
  assert.ok(largura(2.3) > 2.5 * largura(0.5));
  assert.equal(margens(erros.slice(0, 30), desacordos.slice(0, 30))(1), null, 'com poucos dias não arrisca');
});
