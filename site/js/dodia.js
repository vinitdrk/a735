// A previsão de hoje corrigida com o que a estação já mediu. O robô aprende a receita com os dias do passado (robo/dodia.mjs) e
// a aplica quando roda; a página repete a conta com as leituras que chegaram depois.
import { existe } from './numeros.js';

/** Quanto do desvio de uma hora continua na hora seguinte. */
const PERSISTE = 0.8;
/** Horas que podem faltar sem estragar a máxima e a mínima medidas até agora. */
const FALHAS = 2;

/**
 * O que se sabe do dia com as leituras até uma hora.
 * @param curva curva[h]: temperatura prevista para a hora h, de 1 a 24
 * @param horas horas[h]: [temperatura, máxima, mínima] da hora que terminou em h
 * @returns desvio: medido menos previsto agora; em max e min, o que já foi medido e o que se espera do dia inteiro
 */
export function situacao(curva, horas, ate) {
  const lidas = [];
  for (let h = 1; h <= ate; h++) if (horas[h]) lidas.push(horas[h]);
  if (!horas[ate] || !existe(curva[ate]) || lidas.length < ate - FALHAS) return null;
  const desvio = horas[ate][0] - curva[ate];
  const resto = [];
  for (let h = ate + 1; h <= 24; h++) if (existe(curva[h])) resto.push(curva[h] + desvio * PERSISTE ** (h - ate));
  const maior = Math.max(...lidas.map(([, x]) => x));
  const menor = Math.min(...lidas.map(([, , x]) => x));
  return {
    desvio,
    max: { medido: maior, esperado: Math.max(maior, ...resto) },
    min: { medido: menor, esperado: Math.min(menor, ...resto) },
  };
}

/**
 * Corrige a máxima ou a mínima do dia, que nunca fica aquém do que já foi medido.
 * @param base a previsão sem as medições
 * @param receita [pontas da faixa, coeficientes ou null]; sem coeficientes vale o esperado
 */
export function corrigir(v, base, { desvio, [v]: { medido, esperado } }, [[lo, hi], coeficientes]) {
  const limite = v === 'max' ? Math.max : Math.min;
  let valor = esperado;
  if (coeficientes) {
    const [a, b, c] = coeficientes;
    valor = base + a + b * desvio + c * (esperado - base);
  }
  valor = limite(medido, valor);
  return { v: valor, medido, faixa: [limite(medido, valor + lo), limite(medido, valor + hi)] };
}

/**
 * A máxima e a mínima de hoje com as medições até a última hora lida.
 * @param dodia { curva, horas, max, min }, como o robô publica; max e min têm a receita de cada hora
 * @param base { max, min } previstas sem as medições
 * @returns {{ate: number, max: object|null, min: object|null}|null}
 */
export function comMedicoes(dodia, base) {
  if (!dodia) return null;
  const ate = dodia.horas.findLastIndex(Boolean);
  const s = ate > 0 && situacao(dodia.curva, dodia.horas, ate);
  if (!s) return null;
  const de = (v) => (dodia[v][ate] && existe(base[v]) ? corrigir(v, base[v], s, dodia[v][ate]) : null);
  return { ate, max: de('max'), min: de('min') };
}

/** Uma leitura da estação, [hora, 11 medidas], como [hora do dia de 1 a 24, [temperatura, máxima, mínima]]; null sem temperatura. */
export function leituraDoDia([temp, max, min]) {
  return existe(temp) ? [temp, max ?? temp, min ?? temp] : null;
}
