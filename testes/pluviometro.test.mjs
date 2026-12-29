import assert from 'node:assert/strict';
import test from 'node:test';
import { COLUNAS, semPluviometroTravado } from '../robo/era5.mjs';
import { temporalMedido } from '../robo/propria.mjs';
import { COL, INICIO_PREVISOES, N_COLUNAS } from '../site/js/config.js';
import { deIso, inicioDoDia, mesDe, primeiroDia } from '../site/js/tempo.js';

const D0 = deIso(INICIO_PREVISOES);
const leitura = (valores) => Object.assign(Array(N_COLUNAS).fill(null), valores);

/** 40 dias de chuva na estação e no ERA5, com um só valor por dia, ao meio-dia. */
function cenario(naEstacao, noEra, vizinhos) {
  const t0 = inicioDoDia(D0);
  const lista = naEstacao.flatMap((mm, d) =>
    Array.from({ length: 24 }, (_, i) => [t0 + d * 24 + i + 1, leitura({ [COL.chuva]: i === 12 ? mm : 0 })]),
  );
  const chuva = Array.from({ length: 24 * noEra.length + 1 }, (_, i) => ((i - 1) % 24 === 12 ? noEra[(i - 13) / 24] : 0));
  const v = COLUNAS.map((nome) => (nome === 'precipitation' ? chuva : []));
  return semPluviometroTravado(lista, [{ t0, v }], vizinhos);
}
const dias = (n, x) => Array(n).fill(x);

test('zeros com muita chuva no ERA5 são pluviômetro travado, e só eles somem', () => {
  const { lista, periodos } = cenario([10, ...dias(30, 0), 12], [8, ...dias(30, 5), 9]);
  assert.deepEqual(periodos, [[D0 + 1, D0 + 30]]);
  const doDia = (d) => lista.slice(d * 24, d * 24 + 24).map(([, r]) => r[COL.chuva]);
  assert.ok(doDia(5).every((x) => x === null));
  assert.equal(Math.max(...doDia(0)), 10);
  assert.equal(Math.max(...doDia(31)), 12);
});

test('seca de verdade não é pluviômetro travado', () => assert.deepEqual(cenario(dias(60, 0), dias(60, 0.5)).periodos, []));

test('temporal é reconhecido sem o pluviômetro', () => {
  const dia = (mudar) =>
    temporalMedido(
      Array.from({ length: 24 }, (_, i) => {
        const r = { [COL.temp]: 30, [COL.umidade]: 50, [COL.rajada]: 4, ...mudar(i) };
        return [inicioDoDia(D0) + i + 1, leitura(r)];
      }),
      1,
    )[0];
  const vento = (kmh) => ({ [COL.rajada]: kmh / 3.6 });
  assert.equal(
    dia(() => ({})),
    false,
  );
  assert.equal(
    dia((i) => (i >= 15 ? { [COL.temp]: 24, [COL.umidade]: 88, ...vento(35) } : {})),
    true,
  );
  assert.equal(
    dia((i) => (i >= 15 ? { [COL.temp]: 24, [COL.umidade]: 60, ...vento(35) } : {})),
    false,
    'ar seco',
  );
  assert.equal(
    dia((i) => (i >= 15 ? { [COL.temp]: 24, [COL.umidade]: 88 } : {})),
    false,
    'sem vento',
  );
  assert.equal(
    dia((i) => (i === 15 ? vento(55) : {})),
    true,
  );
  assert.equal(
    dia(() => ({ [COL.umidade]: null })),
    null,
  );
});

test('mês em que ela mediu bem menos que os vizinhos é pluviômetro entupido', () => {
  // três meses de 30 dias com 1,5 mm por dia: sem os vizinhos, nada a apontar
  const naEstacao = dias(120, 1.5);
  const meses = [...new Set(naEstacao.map((_, i) => mesDe(D0 + i)))].filter((mes, i, lista) => i > 0 && i < lista.length - 1);
  const [a, b] = meses;
  assert.deepEqual(cenario(naEstacao, naEstacao).periodos, []);
  const { periodos, lista } = cenario(naEstacao, naEstacao, { [a]: [150, 8, 110], [b]: [60, 8, 50] });
  assert.deepEqual(periodos, [[primeiroDia(a), primeiroDia(b) - 1]], 'o mês parecido com o dos vizinhos fica');
  const apagado = lista.find(([hora]) => hora === inicioDoDia(primeiroDia(a)) + 13);
  assert.equal(apagado[1][COL.chuva], null);
});
