// Chance de chuva: a porcentagem de dias em que choveu 1 mm ou mais quando os modelos previam algo parecido.
// Regressão logística com a fração de modelos que prevê chuva e a quantidade média deles, uma para cada antecedência.
// Nas duas contas pesa mais quem costuma acertar a chuva daqui.
import { existe } from '../site/js/numeros.js';
import { resolverSistema } from './algebra.mjs';
import { chegadas, lembrar } from './memoria.mjs';

/** Milímetros no dia a partir dos quais conta como dia de chuva. */
export const CHOVE = 1;
/** O ERA5 chuvisca demais: 2 mm nele acontecem com a mesma frequência que 1 mm no pluviômetro da A735 (22% dos dias). */
const CHOVE_NO_ERA = 2;
/** Da mesma forma, 16 mm no ERA5 são tão raros quanto 20 mm no pluviômetro (5% dos dias). */
const FORTE = 20;
const FORTE_NO_ERA = 16;
const MIN_DIAS = 200;
/** Segura os coeficientes perto de zero quando há poucos dias. */
const FREIO = 1;

/** Se choveu em cada dia: 1, 0 ou NaN. O pluviômetro vem primeiro; onde ele falhou, o ERA5. */
export const choveu = (estacao, era) => passou(estacao, era, CHOVE, CHOVE_NO_ERA);
/** O mesmo para chuva forte, 20 mm ou mais no dia. */
export const choveuForte = (estacao, era) => passou(estacao, era, FORTE, FORTE_NO_ERA).map((x) => (existe(x) ? x === 1 : null));

const passou = (estacao, era, limite, limiteNoEra) =>
  Array.from(estacao, (mm, d) => {
    if (existe(mm)) return mm >= limite ? 1 : 0;
    return existe(era?.[d]) ? +(era[d] >= limiteNoEra) : NaN;
  });

const MIN_PESO = 10;
const MIN_MODELOS = 3;
/** Erro quadrático em log(1 + mm): na escala dos milímetros, um temporal errado pesaria mais que dezenas de dias. */
const PISO_ERRO = 0.02;
/** O erro ao cubo: na chuva os modelos são muito mais desiguais que na temperatura. */
const EXPOENTE = 3;

/**
 * Quanto cada modelo errava a chuva do dia, em cada data do passado.
 * @param previstas previstas[modelo][dia] em mm, numa antecedência
 * @returns { modelo: lembrar() }
 */
export function errosNaChuva(previstas, estacao, era) {
  const real = Array.from(estacao, (mm, d) => (existe(mm) ? mm : (era?.[d] ?? NaN)));
  const chegam = chegadas(estacao, era, real.length);
  const erro = (mm, d) => (Math.log1p(mm) - Math.log1p(real[d])) ** 2;
  return Object.fromEntries(Object.entries(previstas).map(([m, serie]) => [m, lembrar(Array.from(serie, erro), chegam)]));
}

/**
 * A chuva prevista para um dia, com o peso que cada modelo tinha no dia u.
 * @param mm { modelo: milímetros }
 * @returns {{chuva: number, mm: number, mediana: number}} fração que prevê chuva, média (em log) e mediana; NaN com poucos modelos
 */
export function ponderar(mm, erros, u) {
  const votos = Object.entries(mm).flatMap(([m, x]) => {
    const { media, dias } = erros[m] || {};
    if (!existe(x) || !(dias?.[u] >= MIN_PESO)) return [];
    return [[x, 1 / Math.max(media[u], PISO_ERRO) ** EXPOENTE]];
  });
  if (votos.length < MIN_MODELOS) return { chuva: NaN, mm: NaN, mediana: NaN };
  votos.sort((a, b) => a[0] - b[0]);
  const total = votos.reduce((s, [, peso]) => s + peso, 0);
  const media = (f) => votos.reduce((s, [x, peso]) => s + peso * f(x), 0) / total;
  let ate = 0;
  const [mediana] = votos.find(([, peso]) => (ate += peso) >= total / 2);
  return { chuva: media((x) => (x >= CHOVE ? 1 : 0)), mm: Math.expm1(media(Math.log1p)), mediana };
}

const linha = ({ chuva, mm }) => [1, chuva, Math.log1p(mm)];
const sigmoide = (x) => 1 / (1 + Math.exp(-x));

/**
 * @param dias { chuva: fração dos modelos que prevê chuva, mm: média deles } de cada dia passado
 * @param real o que choveu() devolve
 * @returns {(dia: {chuva: number, mm: number}) => number|null} chance de 0 a 1
 */
export function calibrar(dias, real) {
  const X = [];
  const y = [];
  dias.forEach((dia, d) => {
    if (!existe(dia.chuva) || !existe(dia.mm) || !existe(real[d])) return;
    X.push(linha(dia));
    y.push(real[d]);
  });
  if (X.length < MIN_DIAS) return () => null;
  const b = [0, 0, 0];
  const chance = (x) => sigmoide(x.reduce((s, xi, i) => s + xi * b[i], 0));
  // método de Newton: converge em poucas voltas
  for (let volta = 0; volta < 25; volta++) {
    const A = b.map((_, i) => b.map((__, j) => (i === j ? (i ? FREIO : 1e-3) : 0)));
    const g = b.map((bi, i) => -A[i][i] * bi);
    X.forEach((x, n) => {
      const p = chance(x);
      for (let i = 0; i < 3; i++) {
        g[i] += x[i] * (y[n] - p);
        for (let j = 0; j < 3; j++) A[i][j] += x[i] * x[j] * p * (1 - p);
      }
    });
    resolverSistema(A, g).forEach((passo, i) => (b[i] += passo));
  }
  return (dia) => (existe(dia.chuva) && existe(dia.mm) ? chance(linha(dia)) : null);
}
