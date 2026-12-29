import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_DIAS, aprender, descrever } from '../robo/ajuste.mjs';

/** Dias inventados em que a média dos modelos erra para menos no tempo úmido e para mais no seco, fora um pouco de acaso. */
const N = 600;
let semente = 735;
/** Números de 0 a 1 que parecem sorteados, mas são sempre os mesmos. */
function acaso() {
  semente = (Math.imul(semente, 1664525) + 1013904223) >>> 0;
  return semente / 2 ** 32;
}
const orvalhos = Array.from({ length: N }, () => 8 + 14 * acaso());
const dia = (i, orvalho, sol = 200) => ({
  dia: 19000 + i,
  tempo: { chuva: 0.3, sol, orvalho, vento: 8 },
  valor: 20,
  ontem: 20,
  solOntem: 200,
  ia: 0,
});
const traco = (i, orvalho = orvalhos[i]) => descrever(dia(i, orvalho));
const tracos = Array.from({ length: N }, (_, i) => traco(i));
const erroDe = (orvalho) => (orvalho - 15) / 6;
const erros = orvalhos.map((orvalho) => erroDe(orvalho) + acaso() - 0.5);

test('o ajuste aprende o erro de cada tipo de tempo', () => {
  const corrigir = aprender(tracos, erros);
  for (const orvalho of [9, 15, 21]) {
    const x = corrigir(traco(N, orvalho), N);
    assert.ok(Math.abs(x - erroDe(orvalho)) < 0.2, `orvalho de ${orvalho} °C: ${x}`);
  }
});

test('o ajuste de uma data não usa nada medido dali em diante', () => {
  const ate = 400;
  const estragados = erros.map((e, i) => (i >= ate ? 50 : e));
  assert.equal(aprender(tracos, estragados)(traco(ate), ate), aprender(tracos, erros)(traco(ate), ate));
  // e a conta aproveitada dá o mesmo que refazer tudo só com os dias que havia
  const refeita = aprender(tracos.slice(0, ate), erros.slice(0, ate))(traco(ate), ate);
  assert.ok(Math.abs(refeita - aprender(tracos, erros)(traco(ate), ate)) < 1e-9);
});

test('sem dias suficientes ou sem saber o tempo, não ajusta', () => {
  const corrigir = aprender(tracos, erros);
  assert.equal(corrigir(traco(300), MIN_DIAS - 1), null);
  assert.equal(descrever(dia(1, 15, NaN)), null);
  const buracos = erros.map((e, i) => (i % 2 ? NaN : e));
  assert.ok(Number.isFinite(aprender(tracos, buracos)(traco(N, 15), N)), 'dias sem medição são pulados');
});
