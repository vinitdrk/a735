// Segunda etapa da previsão combinada: desconta o que a média dos modelos costuma errar em cada tipo de tempo.
// Compara o dia previsto com todos os dias já medidos e dá mais peso aos parecidos em chuva, sol, umidade, vento, temperatura,
// época do ano e desacordo entre os modelos de IA e os físicos (regressão com núcleo gaussiano, a mesma conta de um processo
// gaussiano). Longe de tudo o que já viu, corrige pouco.
import { existe } from '../site/js/numeros.js';

/** Diferença, em cada característica, a partir da qual dois dias começam a deixar de ser parecidos. */
// prettier-ignore
const ESCALA = {
  chuva: 0.4, sol: 55, orvalho: 4, vento: 5, temperatura: 3.5, secura: 4, epoca: 0.7, mudanca: 2, ia: 1.5, vespera: 1.2,
};
const LARGURA = 0.03;
/** Até onde o erro depende do tipo de tempo e quanto dele é acaso (°C²). */
const SEMELHANCA = 3;
const ACASO = 2;
/** Deixa livre o erro médio de todos os dias, que não depende do tipo de tempo. */
const NIVEL = 10;
/** Com menos dias medidos que isto, a correção ainda atrapalha mais do que ajuda. */
export const MIN_DIAS = 120;
/** Dias mais velhos que isto ficam de fora: os modelos mudam, e a conta cresce com o cubo dos dias. */
const JANELA = 3 * 365;

/**
 * As características de um dia previsto, ou null se falta alguma.
 * @param dia dias desde 1970
 * @param tempo { chuva: fração dos modelos que prevê 1 mm ou mais, sol: radiação média, orvalho: média do dia, vento: média da
 *   madrugada, que decide se o ar frio se acumula perto do chão }
 * @param valor média dos modelos para a máxima ou a mínima; ontem: a mesma média para o dia anterior
 * @param solOntem radiação do dia anterior, que aquece ou não o chão; ia: quanto os modelos de IA preveem a mais que os físicos
 * @param erroOntem quanto ela errou ontem; undefined quando a previsão é de véspera ou mais, 0 quando não se sabe
 */
export function descrever({ dia, tempo, valor, ontem, solOntem, ia, erroOntem }) {
  const angulo = (2 * Math.PI * dia) / 365.25;
  const x = [
    tempo.chuva / ESCALA.chuva,
    tempo.sol / ESCALA.sol,
    tempo.orvalho / ESCALA.orvalho,
    valor / ESCALA.temperatura,
    (valor - tempo.orvalho) / ESCALA.secura,
    Math.sin(angulo) / ESCALA.epoca,
    Math.cos(angulo) / ESCALA.epoca,
    (valor - ontem) / ESCALA.mudanca,
    tempo.vento / ESCALA.vento,
    solOntem / ESCALA.sol,
    ia / ESCALA.ia,
  ];
  if (erroOntem !== undefined) x.push(erroOntem / ESCALA.vespera);
  return x.every(existe) ? Float64Array.from(x) : null;
}

function parecidos(x, y) {
  let d = 0;
  for (let i = 0; i < x.length; i++) d += (x[i] - y[i]) ** 2;
  return NIVEL + SEMELHANCA * Math.exp(-LARGURA * d);
}

/**
 * Aprende com os dias medidos. Os dias entram em ordem na fatoração de Cholesky, então o começo dela já é a resposta que se
 * teria em cada data passada: dá para simular o passado sem refazer a conta e sem olhar o futuro.
 * @param tracos características de cada dia, ou null
 * @param erros medido menos a média dos modelos, NaN onde não se sabe
 * @returns {(x: Float64Array, antesDe: number) => number|null} correção para um dia, só com o que foi medido antes de antesDe
 */
export function aprender(tracos, erros) {
  const dias = [];
  const linhas = []; // a matriz triangular
  const z = []; // solução parcial para os erros
  for (let d = Math.max(0, tracos.length - JANELA); d < tracos.length; d++) {
    if (!tracos[d] || !existe(erros[d])) continue;
    const n = dias.length;
    const linha = resolver(linhas, n, (k) => parecidos(tracos[d], tracos[dias[k]]));
    let sobra = NIVEL + SEMELHANCA + ACASO;
    let erro = erros[d];
    for (let k = 0; k < n; k++) {
      sobra -= linha[k] ** 2;
      erro -= linha[k] * z[k];
    }
    const pivo = Math.sqrt(sobra);
    dias.push(d);
    linhas.push(Float64Array.of(...linha, pivo));
    z.push(erro / pivo);
  }

  return (x, antesDe) => {
    let n = dias.length;
    while (n && dias[n - 1] >= antesDe) n--;
    if (n < MIN_DIAS) return null;
    const w = resolver(linhas, n, (k) => parecidos(x, tracos[dias[k]]));
    let soma = 0;
    for (let k = 0; k < n; k++) soma += w[k] * z[k];
    return soma;
  };
}

/** Resolve L·w = b, com as n primeiras linhas da matriz triangular L. */
function resolver(L, n, b) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const linha = L[i];
    let s = b(i);
    for (let k = 0; k < i; k++) s -= linha[k] * w[k];
    w[i] = s / linha[i];
  }
  return w;
}
