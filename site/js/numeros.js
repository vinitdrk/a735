// Números: testes, médias e escrita em português.

/** Verdadeiro só para número de verdade (nem null, nem NaN, nem infinito). */
export const existe = (x) => x != null && Number.isFinite(x);

export function media(lista) {
  let soma = 0;
  for (const x of lista) soma += x;
  return lista.length ? soma / lista.length : NaN;
}

/** Menor e maior valor existente. Percorre a lista: Math.min(...lista) estoura com listas longas. */
export function extremos(lista) {
  let min = Infinity;
  let max = -Infinity;
  for (const x of lista) {
    if (!existe(x)) continue;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return min <= max ? [min, max] : null;
}

const formatos = [0, 1, 2].map(
  (casas) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }),
);
const SEM_VALOR = '–';

/** 1234.5 → "1.234,5"; valor ausente → "–". */
export function numero(x, casas = 1) {
  if (!existe(x)) return SEM_VALOR;
  return formatos[casas].format(x).replace('-', '−');
}
/** Com sinal: "+0,4", "−1,2", "0,0". */
export function comSinal(x, casas = 1) {
  if (!existe(x)) return SEM_VALOR;
  const arredondado = +x.toFixed(casas) || 0;
  return (arredondado > 0 ? '+' : '') + numero(arredondado, casas);
}
/** Para planilhas: vírgula decimal, sinal de menos comum e vazio no lugar do que falta. */
export const paraPlanilha = (x, casas = 2) => (existe(x) ? String(+x.toFixed(casas)).replace('.', ',') : '');

export const plural = (n, um, varios) => (n === 1 ? um : varios);

/** Diferença entre dois valores como a página os escreve, com uma casa: 37,2 contra 32,2 são 5,0, mesmo que por trás sejam 4,97. */
export const diferenca = (a, b) => (Math.round(a * 10) - Math.round(b * 10)) / 10;
