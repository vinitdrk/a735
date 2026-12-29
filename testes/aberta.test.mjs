import assert from 'node:assert/strict';
import test from 'node:test';
import { previsaoAberta } from '../robo/aberta.mjs';

const v = (x, faixa) => ({ v: x, faixa });
const dia = (n, max, min, chuva) => ({ dia: `2026-12-${n}`, max: max && v(max), min: min && v(min), chuva });
const previsao = {
  em: Date.UTC(2026, 11, 29, 12),
  prox: [
    { ...dia(29, 38.2, 24.1, [2, 12, 0.4, 23]), max: v(38.2, [37, 39.6]) },
    dia(30, 36.9, 23, [9, 12, 8.1, 88]),
    dia(31, null, 20, null),
  ],
  avisos: [
    {
      tipo: 'calor',
      de: 0,
      ate: 1,
      pico: 0,
      valor: 38.2,
      nivel: 2,
      quantos: 10,
      total: 13,
      acerto: 70,
      comum: 3,
      dias: 10,
      jaFaz: 6,
    },
    {
      tipo: 'acumulado',
      de: 0,
      ate: 1,
      pico: 1,
      valor: 90,
      nivel: 2,
      quantos: 5,
      total: 11,
      limite: 80,
      acerto: 50,
      comum: null,
    },
    { tipo: 'coisa-nova', de: 0, ate: 0, pico: 0, valor: 1, nivel: 1 },
  ],
};
const normal = Array(12).fill([32.04, 21, 1, 1]);

test('o arquivo para outros aplicativos leva datas, textos e níveis prontos', () => {
  const { dias, avisos, atualizada, formato } = previsaoAberta(previsao, normal);
  assert.equal(formato, 1);
  assert.equal(atualizada, '2026-12-29T12:00:00.000Z');
  assert.equal(dias.length, 2, 'dia sem máxima fica de fora');
  assert.deepEqual(dias[0], {
    dia: '2026-12-29',
    max: 38.2,
    min: 24.1,
    faixaMax: [37, 39.6],
    faixaMin: null,
    normalMax: 32,
    normalMin: 21,
    chanceDeChuva: 25,
    mm: 0.4,
  });
  assert.equal(avisos.length, 2, 'tipo sem texto não sai');
  assert.match(avisos[1].texto, /5 de 11 modelos somam 80.mm ou mais em 2 dias\. O mais chuvoso deve ser o dia 30\./);
  assert.equal(avisos[1].acerto, 'Alertas assim acertam cerca de 50% das vezes.');
  const { de, ate, nivel, cor, titulo, texto } = avisos[0];
  assert.deepEqual([de, ate, nivel, cor, titulo], ['2026-12-29', '2026-12-30', 2, 'laranja', 'Onda de calor']);
  assert.match(texto, /10 de 13 modelos/);
  assert.match(texto, /Já dura 6 dias e deve completar 10\./);
  assert.match(texto, /Máxima de até 38,2.°C, 6,2.°C acima do normal\./);
});

test('a previsão de hoje sai corrigida pelas medições', () => {
  // às 14h a estação já mediu 39 °C; a receita das 14h não tem coeficientes, então vale a curva
  const horas = [null, ...Array.from({ length: 14 }, (_, i) => [25 + i, 25 + i, 24 + i])];
  const curva = [null, ...Array.from({ length: 24 }, (_, i) => (i < 14 ? 25 + i : 38 - (i - 13)))];
  const receita = Array(25).fill([[-0.2, 0.3], null]);
  const { dias } = previsaoAberta({ ...previsao, dodia: { curva, horas, max: receita, min: receita } }, normal);
  assert.deepEqual([dias[0].max, dias[0].faixaMax, dias[0].medidoAte], [38, [38, 38.3], 14]);
  assert.deepEqual([dias[0].min, dias[0].faixaMin], [24, [23.8, 24]]);
  assert.equal(dias[1].medidoAte, undefined, 'só hoje tem medições');
});
