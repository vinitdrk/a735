import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrar, choveu, errosNaChuva, ponderar } from '../robo/chuva.mjs';

test('o pluviômetro vem primeiro; sem ele, o ERA5 com limite próprio', () => {
  assert.deepEqual(choveu([0.8, 1, NaN, NaN, NaN], [9, 0, 1.5, 2, NaN]), [0, 1, 0, 1, NaN]);
});

test('a chance é a frequência com que choveu em dias parecidos', () => {
  // um terço dos dias em cada caso; chove em 5%, 40% e 90% deles
  const casos = [
    [{ chuva: 0, mm: 0 }, 0.05],
    [{ chuva: 0.5, mm: 2 }, 0.4],
    [{ chuva: 1, mm: 12 }, 0.9],
  ];
  const dias = [];
  const real = [];
  for (let i = 0; i < 900; i++) {
    const [dia, chance] = casos[i % 3];
    dias.push(dia);
    real.push((Math.floor(i / 3) % 20) / 20 < chance ? 1 : 0);
  }
  dias.push({ chuva: NaN, mm: NaN });
  real.push(1);
  const prever = calibrar(dias, real);
  for (const [dia, chance] of casos) assert.ok(Math.abs(prever(dia) - chance) < 0.06, `${prever(dia)} em vez de ${chance}`);
  assert.equal(prever({ chuva: NaN, mm: 1 }), null);
  assert.equal(calibrar(dias.slice(0, 100), real)(dias[0]), null, 'com poucos dias não arrisca');
});

test('na chuva pesa mais quem acerta mais, e só com o que já se sabia', () => {
  const nd = 60;
  const real = Array.from({ length: nd }, (_, d) => (d % 3 ? 0 : 10));
  // um modelo certo, dois que erram o dia e um novo demais para pesar
  const previstas = { certo: real, a: real.map((_, d) => real[(d + 1) % nd]), b: real.map((_, d) => real[(d + 2) % nd]) };
  previstas.novo = real.map((x, d) => (d < nd - 5 ? NaN : x));
  const erros = errosNaChuva(previstas, real, null);
  const hoje = { certo: 12, a: 0, b: 0, novo: 0 };
  const { chuva, mm, mediana } = ponderar(hoje, erros, nd);
  assert.ok(chuva > 0.9 && mm > 9, `${chuva} e ${mm}`);
  assert.equal(mediana, 12);
  assert.ok(Number.isNaN(ponderar(hoje, erros, 5).chuva), 'com 5 dias ninguém tem peso');
  const estragada = errosNaChuva(
    previstas,
    real.map((x, d) => (d >= 40 ? 99 : x)),
    null,
  );
  assert.deepEqual(ponderar(hoje, estragada, 40), ponderar(hoje, erros, 40));
});
