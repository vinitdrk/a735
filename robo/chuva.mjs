// Chance de chuva: a porcentagem de dias em que choveu 1 mm ou mais quando os modelos previam algo parecido.
// Regressão logística com a fração de modelos que prevê chuva e a quantidade média deles, uma para cada antecedência.
import { existe } from '../site/js/numeros.js';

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
    resolver(A, g).forEach((passo, i) => (b[i] += passo));
  }
  return (dia) => (existe(dia.chuva) && existe(dia.mm) ? chance(linha(dia)) : null);
}

/** Eliminação de Gauss num sistema pequeno. A matriz é sempre positiva, então não precisa trocar linhas. */
function resolver(A, g) {
  const n = g.length;
  for (let i = 0; i < n; i++)
    for (let k = i + 1; k < n; k++) {
      const f = A[k][i] / A[i][i];
      for (let j = i; j < n; j++) A[k][j] -= f * A[i][j];
      g[k] -= f * g[i];
    }
  const x = Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = g[i];
    for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j];
    x[i] = s / A[i][i];
  }
  return x;
}
