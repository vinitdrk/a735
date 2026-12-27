import test from 'node:test';
import assert from 'node:assert/strict';
import { comSinal, extremos, numero, paraPlanilha } from '../site/js/numeros.js';
import { compactar, escalaDe, expandir } from '../site/js/pacote.js';
import { deIso, diaDe, horaLocal, inicioDoDia, intervalo, iso, mesesEntre, momento } from '../site/js/tempo.js';

test('o dia começa às 3h UTC', () => {
  const d = deIso('2026-12-27');
  assert.equal(inicioDoDia(d), Date.parse('2026-12-27T03:00Z') / 36e5);
  assert.equal(diaDe(inicioDoDia(d) - 1), d - 1);
  assert.equal(horaLocal(inicioDoDia(d) + 10), 10);
  assert.equal(iso(d), '2026-12-27');
});

test('meses entre duas datas, na virada do ano e em fevereiro', () => {
  assert.deepEqual(mesesEntre(deIso('2025-11-30'), deIso('2026-01-01')), ['2025-11', '2025-12', '2026-01']);
  assert.deepEqual(mesesEntre(deIso('2026-01-31'), deIso('2026-03-01')), ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(mesesEntre(deIso('2026-02-10'), deIso('2026-02-10')), ['2026-02']);
});

test('datas por extenso e horário de Brasília', () => {
  assert.equal(intervalo(deIso('2026-12-13'), deIso('2026-12-27')), '13 a 27 de dezembro de 2026');
  assert.equal(intervalo(deIso('2025-12-30'), deIso('2026-01-02')), '30 de dezembro de 2025 a 2 de janeiro de 2026');
  assert.equal(momento(Date.parse('2026-12-27T13:34Z')), '27/12, 10:34');
});

test('números em português', () => {
  assert.equal(numero(-1234.56, 1), '−1.234,6');
  assert.equal(numero(NaN), '–');
  assert.equal(comSinal(-0.04, 1), '0,0');
  assert.equal(comSinal(0.4, 1), '+0,4');
  assert.equal(paraPlanilha(-1.5), '-1,5');
  assert.equal(paraPlanilha(null), '');
  assert.deepEqual(extremos([null, 3, NaN, -1]), [-1, 3]);
  assert.equal(extremos([NaN]), null);
});

test('compactar e expandir devolvem os mesmos valores', () => {
  const serie = [22.3, 22.1, null, undefined, 22.4, -0.1, 0, 1234.5, null];
  const escala = escalaDe([serie]);
  assert.equal(escala, 10);
  const pacote = compactar(serie, escala);
  assert.deepEqual(pacote.slice(0, 3), [223, -2, null]);
  const volta = expandir(pacote, escala, serie.length);
  serie.forEach((x, i) => (x == null ? assert.ok(Number.isNaN(volta[i])) : assert.equal(volta[i], x)));
});
