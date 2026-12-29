import assert from 'node:assert/strict';
import test from 'node:test';
import { episodios } from '../robo/episodios.mjs';
import { COL, N_COLUNAS } from '../site/js/config.js';
import { deIso, inicioDoDia } from '../site/js/tempo.js';

const NORMAL = Array(12).fill([32, 20]);
const HOJE = deIso('2020-03-01');

/** Horas de cada dia a partir de 1/1/2020; mudar(d) devolve o que o dia tem de diferente. */
function rodar(mudar, resto = {}) {
  const lista = [];
  for (let d = deIso('2020-01-01'); d < HOJE; d++) {
    const dia = { max: 32, min: 20, mm: 2, umidade: 50, horaSeca: 15, rajada: 5, ...mudar(d - deIso('2020-01-01')) };
    if (dia.falta) continue;
    for (let h = 1; h <= 24; h++) {
      const r = Array(N_COLUNAS).fill(null);
      [r[COL.temp], r[COL.tempMax], r[COL.tempMin]] = [25, h === 15 ? dia.max : 26, h === 6 ? dia.min : 24];
      r[COL.chuva] = h === 18 ? dia.mm : 0;
      r[COL.umidade] = h === dia.horaSeca ? dia.umidade : 70;
      r[COL.rajada] = h === 17 ? dia.rajada : 1;
      lista.push([inicioDoDia(d) + h, r]);
    }
  }
  return episodios({ lista, extras: new Map(), eras: eraDe(() => ({})), normal: NORMAL, hoje: HOJE, onda: null, ...resto });
}
/** ERA5 de 2020 com a mesma umidade e chuva em todas as horas do dia. */
function eraDe(mudar) {
  const inicio = deIso('2020-01-01');
  const v = Array.from({ length: 9 }, () => []);
  for (let d = 0; d < 60; d++)
    for (let h = 0; h < 24; h++) {
      const { umidade = 50, mm = 0 } = mudar(d);
      v.forEach((c, k) => c.push(k === 2 ? umidade : k === 8 ? mm / 24 : 0));
    }
  return [{ t0: inicioDoDia(inicio) + 1, v }];
}

test('onda de calor: trégua conta, menos de 3 dias quentes não', () => {
  const { calor } = rodar((d) => ({ max: [38, 38, 35, 38.5][d - 10] ?? (d === 30 ? 41 : 32) }));
  assert.equal(calor.length, 1);
  const [o] = calor;
  assert.deepEqual([o.de, o.ate, o.dias, o.valor, o.quando, o.doEra], ['2020-01-11', '2020-01-14', 4, 38.5, '2020-01-14', 0]);
});

test('onda em curso vai até ontem, mesmo com trégua no fim', () => {
  const max = { 55: 38, 56: 38, 57: 38, 58: 35, 59: 35 };
  const { calor } = rodar((d) => ({ max: max[d] ?? 32 }), { onda: '2020-02-25' });
  assert.deepEqual([calor[0].de, calor[0].ate, calor[0].dias, calor[0].emCurso], ['2020-02-25', '2020-02-29', 5, true]);
  assert.equal(calor.length, 1);
});

test('dia sem medição entra na onda pelo ERA5, e é contado; nos recordes, não', () => {
  const extras = new Map([[deIso('2020-01-12'), [45, 20, 0]]]);
  const { calor, quentes } = rodar((d) => (d === 11 ? { falta: true } : { max: d === 10 || d === 12 ? 38 : 32 }), { extras });
  assert.deepEqual([calor[0].dias, calor[0].doEra, calor[0].valor], [3, 1, 45]);
  assert.equal(quentes[0].valor, 38);
});

test('estiagem: pluviômetro parado, com chuva no ERA5, fica fora', () => {
  const seco = (d) => ({ mm: (d >= 5 && d < 15) || (d >= 30 && d < 50) ? 0 : 5 });
  const eras = eraDe((d) => ({ mm: d >= 30 && d < 50 ? 6 : 0 }));
  const { estiagem } = rodar(seco, { eras });
  assert.deepEqual(
    estiagem.map((e) => [e.de, e.dias]),
    [['2020-01-06', 10]],
  );
});

test('ar seco: leitura de madrugada ou longe do ERA5 é defeito do sensor', () => {
  const dias = { 10: { umidade: 10, horaSeca: 3 }, 20: { umidade: 12 }, 25: { umidade: 18 } };
  const eras = eraDe((d) => ({ umidade: d === 25 ? 25 : 50 }));
  assert.deepEqual(rodar((d) => dias[d] || {}, { eras }).seco[0], { dia: '2020-01-26', valor: 18, hora: 15 });
});

test('maiores somas de 5 dias não se repetem', () => {
  const { chuva5, chuva } = rodar((d) => ({ mm: { 10: 60, 11: 50, 40: 80 }[d] ?? 0 }));
  assert.deepEqual([chuva5[0].valor, chuva5[1].valor, chuva[0].valor], [110, 80, 80]);
});
