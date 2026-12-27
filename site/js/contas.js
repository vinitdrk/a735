// As contas da validação. Trabalham com Float64Array, em que NaN é buraco, e não dependem da página.
import { REFERENCIAS } from './config.js';

const tem = (x) => x === x;

/** Quanto de cobertura, em relação ao modelo mais completo, põe um modelo na amostra comum. */
const COBERTURA = 0.8;
/** Modelo novo, que só começou depois desta parte da amostra, também fica fora dela: levaria embora o começo de todos. */
const COMECO = 0.1;
const DIAS_VIES = 30;
const MIN_VIES = 7;

/**
 * Métricas de uma série contra o medido.
 * @param P previsto, O medido, R persistência
 * @param indices posições que entram na conta
 * @param c variável: tolerancia, chuva e dia
 */
export function metricas(P, O, R, indices, c) {
  const n = indices.length;
  if (!n) return null;
  let absoluto = 0;
  let quadrado = 0;
  let soma = 0;
  let acertos = 0;
  let pior = 0;
  let somaP = 0;
  let somaO = 0;
  let detectadas = 0; // choveu e o modelo previu
  let perdidas = 0; // choveu e ele não previu
  let falsas = 0; // previu e não choveu
  let nR = 0;
  let erroR = 0;
  let erroNoR = 0;
  for (const i of indices) {
    const e = P[i] - O[i];
    const a = Math.abs(e);
    absoluto += a;
    quadrado += e * e;
    soma += e;
    if (a <= c.tolerancia) acertos++;
    if (a > Math.abs(pior)) pior = e;
    somaP += P[i];
    somaO += O[i];
    if (c.chuva) {
      const previu = P[i] >= 1;
      const choveu = O[i] >= 1;
      if (previu && choveu) detectadas++;
      else if (choveu) perdidas++;
      else if (previu) falsas++;
    }
    if (tem(R[i])) {
      nR++;
      erroR += Math.abs(R[i] - O[i]);
      erroNoR += a;
    }
  }
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (const i of indices) {
    const x = P[i] - somaP / n;
    const y = O[i] - somaO / n;
    xy += x * y;
    xx += x * x;
    yy += y * y;
  }
  const bastante = nR >= (c.dia ? 3 : 24);
  return {
    n,
    mae: absoluto / n,
    rmse: Math.sqrt(quadrado / n),
    vies: soma / n,
    r: n > 2 && xx && yy ? xy / Math.sqrt(xx * yy) : NaN,
    hit: (acertos / n) * 100,
    pior,
    ganho: bastante && erroR ? (1 - erroNoR / nR / (erroR / nR)) * 100 : NaN,
    pod: detectadas + perdidas ? (detectadas / (detectadas + perdidas)) * 100 : NaN,
    far: detectadas + falsas ? (falsas / (detectadas + falsas)) * 100 : NaN,
  };
}

/**
 * Tira de cada previsão o erro médio dos 30 dias anteriores, na mesma hora do dia.
 * Só usa dias que já eram conhecidos quando a previsão foi feita, e precisa de pelo menos 7.
 * @param porDia valores por dia: 24 ou 1
 */
export function semVies(P, O, porDia, antes, [piso, teto] = [-Infinity, Infinity]) {
  const dias = P.length / porDia;
  const saida = new Float64Array(P.length).fill(NaN);
  const quando = new Int32Array(dias);
  const erros = new Float64Array(dias);
  for (let h = 0; h < porDia; h++) {
    let inicio = 0;
    let fim = 0;
    let soma = 0;
    for (let d = 0; d < dias; d++) {
      const j = d - antes - 1; // último dia já medido quando a previsão saiu
      const k = j * porDia + h;
      if (j >= 0 && tem(P[k]) && tem(O[k])) {
        quando[fim] = j;
        erros[fim] = P[k] - O[k];
        soma += erros[fim++];
      }
      while (inicio < fim && quando[inicio] <= j - DIAS_VIES) soma -= erros[inicio++];
      const i = d * porDia + h;
      if (fim - inicio >= MIN_VIES && tem(P[i])) saida[i] = Math.min(teto, Math.max(piso, P[i] - soma / (fim - inicio)));
    }
  }
  return saida;
}

/**
 * O ranking. Todos os modelos com cobertura boa são medidos exatamente nos mesmos horários.
 * @param c variável
 * @param O medido; R: persistência
 * @param previsoes [{ modelo, P, P0 }], com P0 = previsão antes da correção de viés
 * @param combinada série da combinada do site, ou null
 * @returns {{linhas: object[], indices: number[]}} linhas em ordem de erro; as parciais ficam no fim
 */
export function avaliar({ c, O, R, previsoes, combinada }) {
  const n = O.length;
  const comMedida = (P) => {
    const lista = [];
    for (let i = 0; i < n; i++) if (tem(O[i]) && tem(P[i])) lista.push(i);
    return lista;
  };
  const S = previsoes.map((p) => ({ ...p, cobre: comMedida(p.P) })).filter((p) => p.cobre.length);
  if (!S.length) return { linhas: [], indices: [] };

  const maior = Math.max(...S.map((s) => s.cobre.length));
  const amostra = S.find((s) => s.cobre.length === maior).cobre;
  const perdeOComeco = (s) => amostra.findIndex((i) => i >= s.cobre[0]) > COMECO * maior;
  const cheias = S.filter((s) => s.cobre.length >= COBERTURA * maior && !perdeOComeco(s));
  const indices = cheias[0].cobre.filter((i) => cheias.every((s) => tem(s.P[i])));

  const linhas = [];
  for (const { modelo, P, P0, cobre } of S) {
    const parcial = !cheias.some((s) => s.modelo === modelo);
    const quais = parcial ? cobre : indices;
    const q = metricas(P, O, R, quais, c);
    if (q) linhas.push({ modelo, P, parcial, q, q0: P0 && metricas(P0, O, R, quais, c) });
  }
  if (cheias.length > 2) {
    const P = new Float64Array(n).fill(NaN);
    for (let i = 0; i < n; i++) {
      let soma = 0;
      for (const s of cheias) soma += s.P[i]; // com um buraco, a soma vira NaN
      P[i] = soma / cheias.length;
    }
    const q = metricas(P, O, R, indices, c);
    if (q) linhas.push({ modelo: REFERENCIAS.media, P, parcial: false, q });
  }
  const comPersistencia = indices.filter((i) => tem(R[i]));
  if (comPersistencia.length >= (c.dia ? 3 : 24))
    linhas.push({ modelo: REFERENCIAS.pers, P: R, parcial: false, q: { ...metricas(R, O, R, comPersistencia, c), ganho: NaN } });
  if (combinada) {
    const quais = indices.filter((i) => tem(combinada[i]));
    const q = metricas(combinada, O, R, quais, c);
    if (q) linhas.push({ modelo: REFERENCIAS.comb, P: combinada, parcial: quais.length < COBERTURA * indices.length, q });
  }
  linhas.sort((x, y) => x.parcial - y.parcial || x.q.mae - y.q.mae);
  return { linhas, indices };
}

/** Viés médio em cada hora do dia. */
export function viesPorHora(P, O, horaDe) {
  const soma = new Float64Array(24);
  const n = new Uint32Array(24);
  for (let i = 0; i < P.length; i++) {
    if (!tem(P[i]) || !tem(O[i])) continue;
    soma[horaDe(i)] += P[i] - O[i];
    n[horaDe(i)]++;
  }
  return Array.from(soma, (s, h) => (n[h] ? s / n[h] : NaN));
}
