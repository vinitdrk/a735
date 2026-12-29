// A faixa em que caem 8 de cada 10 dias. Quando os modelos discordam, a combinada erra mais, e a faixa alarga.
import { existe, media } from '../site/js/numeros.js';

/** Só o último ano: o tempo de antes tinha menos modelos. */
const JANELA = 365;
const MIN_DIAS = 60;
/** Por mais que os modelos concordem, o erro esperado não fica abaixo desta fração do erro médio. */
const PISO = 0.35;

/**
 * @param erros medido menos previsto em cada dia, NaN onde não se sabe
 * @param desacordos desvio padrão entre os modelos em cada dia
 * @returns {(desacordo: number) => [number, number]|null} quanto somar à previsão para ter as pontas da faixa
 */
export function margens(erros, desacordos) {
  const dias = [];
  for (let d = Math.max(0, erros.length - JANELA); d < erros.length; d++)
    if (existe(erros[d]) && existe(desacordos[d])) dias.push([desacordos[d], erros[d]]);
  if (dias.length < MIN_DIAS) return () => null;

  // o tamanho do erro cresce em linha reta com o desacordo (mínimos quadrados)
  const [centro, medio] = [media(dias.map(([x]) => x)), media(dias.map(([, e]) => Math.abs(e)))];
  const variancia = media(dias.map(([x]) => (x - centro) ** 2));
  const inclinacao = variancia ? media(dias.map(([x, e]) => (x - centro) * Math.abs(e))) / variancia : 0;
  const esperado = (x) => Math.max(PISO * medio, medio + inclinacao * (x - centro));

  // a faixa vem dos erros medidos em relação ao tamanho esperado
  const relativos = dias.map(([x, e]) => e / esperado(x)).sort((a, b) => a - b);
  const quantil = (p) => relativos[Math.round(p * (relativos.length - 1))];
  return (desacordo) => (existe(desacordo) ? [0.1, 0.9].map((p) => quantil(p) * esperado(desacordo)) : null);
}
