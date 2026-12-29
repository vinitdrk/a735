// Aprende, com os dias do passado, quanto a máxima e a mínima previstas mudam com o que a estação já mediu até cada hora.
import { corrigir, leituraDoDia, situacao } from '../site/js/dodia.js';
import { existe, media } from '../site/js/numeros.js';
import { diaDe, inicioDoDia } from '../site/js/tempo.js';
import { resolverSistema } from './algebra.mjs';

/** O erro médio de cada hora sai dos 30 dias anteriores. */
const DIAS_VIES = 30;
const MIN_VIES = 7;
const MIN_DIAS = 100;
/** Só corrige quando isso reduz o erro médio em pelo menos 3%. */
const GANHO = 0.03;
const HORAS = Array.from({ length: 24 }, (_, i) => i + 1);

const casas = (x, n) => +x.toFixed(n);

/** Leituras de cada dia: saida[dia][h] = [temperatura, máxima, mínima] da hora que terminou em h, de 1 a 24. */
function porDia(lista, d0, dias) {
  const saida = Array.from({ length: dias }, () => Array(25).fill(null));
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1);
    if (saida[dia - d0]) saida[dia - d0][hora - inicioDoDia(dia)] = leituraDoDia(r);
  }
  return saida;
}

/** A curva prevista de cada dia, sem o erro que ela vinha tendo em cada hora. */
function semVies(curvas, horas) {
  return curvas.map((curva, d) =>
    curva.map((x, h) => {
      const erros = [];
      for (let j = Math.max(0, d - DIAS_VIES); j < d; j++) {
        const erro = (horas[j][h]?.[0] ?? NaN) - curvas[j][h];
        if (existe(erro)) erros.push(erro);
      }
      return erros.length >= MIN_VIES ? x + media(erros) : x;
    }),
  );
}

/** Coeficientes [a, b, c] de erro = a + b·desvio + c·(esperado − previsto), por mínimos quadrados. */
function regressao(linhas) {
  const A = [0, 1, 2].map(() => [0, 0, 0]);
  const b = [0, 0, 0];
  for (const { x, y } of linhas)
    x.forEach((xi, i) => {
      b[i] += xi * y;
      x.forEach((xj, j) => (A[i][j] += xi * xj));
    });
  A.forEach((linha, i) => (linha[i] += 1e-6));
  return resolverSistema(A, b);
}

/**
 * @param curvas curvas[dia][h]: temperatura prevista no próprio dia para a hora h, de 1 a 24; a última é a de hoje
 * @param lista medições em ordem, com as de hoje
 * @param medido { max, min } de cada dia inteiro; previsto: o que a combinada previa no próprio dia
 * @returns { curva, horas, max, min } de hoje, como comMedicoes() espera
 */
export function receitaDoDia({ curvas, lista, d0, medido, previsto }) {
  const horas = porDia(lista, d0, curvas.length);
  const limpas = semVies(curvas, horas);
  const hoje = curvas.length - 1;
  const saida = { curva: limpas[hoje].map((x) => (existe(x) ? casas(x, 2) : null)), horas: horas[hoje] };
  for (const v of ['max', 'min']) {
    saida[v] = [null];
    for (const h of HORAS) {
      const linhas = [];
      for (let d = 0; d < hoje; d++) {
        const base = previsto[v][d];
        const s = existe(base) && existe(medido[v][d]) && situacao(limpas[d], horas[d], h);
        if (s) linhas.push({ d, base, s, x: [1, s.desvio, s[v].esperado - base], y: medido[v][d] - base });
      }
      saida[v].push(linhas.length < MIN_DIAS ? null : escolher(v, linhas));
    }
  }
  return saida;
}

/** Entre a regressão e a própria curva, a que erra menos, com a faixa de 80% dela; null se nenhuma ajuda. */
function escolher(v, linhas) {
  const errosDe = (coeficientes) =>
    linhas.map(({ base, s, y }) => base + y - corrigir(v, base, s, [[0, 0], coeficientes]).v).sort((a, b) => a - b);
  const tamanho = (erros) => media(erros.map(Math.abs));
  const coeficientes = regressao(linhas).map((x) => casas(x, 3));
  const [, erros, usados] = [coeficientes, null]
    .map((c) => [c, errosDe(c)])
    .map(([c, e]) => [tamanho(e), e, c])
    .sort((a, b) => a[0] - b[0])[0];
  if (tamanho(erros) > (1 - GANHO) * media(linhas.map(({ y }) => Math.abs(y)))) return null;
  const quantil = (p) => casas(erros[Math.round(p * (erros.length - 1))], 2);
  return [[quantil(0.1), quantil(0.9)], usados];
}
