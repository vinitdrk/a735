// A faixa em que caem 8 de cada 10 dias. Quando os modelos discordam, a combinada erra mais, e a faixa alarga.
import { existe, media } from '../site/js/numeros.js';

/** Só o último ano: o tempo de antes tinha menos modelos. */
const JANELA = 365;
const MIN_DIAS = 60;
/** Por mais que os modelos concordem, o erro esperado não fica abaixo desta fração do erro médio. */
const PISO = 0.35;
/**
 * Na mínima, o erro muda com a época: no verão ela é mais fácil de prever. Valem então todos os anos, e cada dia pesa pela distância
 * no calendário até o dia previsto. Em 540 dias, a faixa do verão encolheu 11% e a do resto do ano ficou igual, com 80% de acerto
 * nos dois. Na máxima isso não ajudou.
 */
const EPOCA = 30; // dias
/** Peso do erro médio do ano todo, em dias, para a época não mandar demais. */
const FREIO = 60;

/**
 * @param erros medido menos previsto em cada dia, NaN onde não se sabe
 * @param desacordos desvio padrão entre os modelos em cada dia
 * @param porEpoca levar em conta a época do ano; o dia previsto é o seguinte ao último
 * @returns {(desacordo: number) => [number, number]|null} quanto somar à previsão para ter as pontas da faixa
 */
export function margens(erros, desacordos, porEpoca = false) {
  const dias = [];
  for (let d = porEpoca ? 0 : Math.max(0, erros.length - JANELA); d < erros.length; d++)
    if (existe(erros[d]) && existe(desacordos[d])) dias.push([desacordos[d], erros[d], d]);
  if (dias.length < MIN_DIAS) return () => null;

  // o tamanho do erro cresce em linha reta com o desacordo (mínimos quadrados)
  const [centro, medio] = [media(dias.map(([x]) => x)), media(dias.map(([, e]) => Math.abs(e)))];
  const variancia = media(dias.map(([x]) => (x - centro) ** 2));
  const inclinacao = variancia ? media(dias.map(([x, e]) => (x - centro) * Math.abs(e))) / variancia : 0;
  const semEpoca = (x) => Math.max(PISO * medio, medio + inclinacao * (x - centro));
  const daEpoca = porEpoca ? fatorDaEpoca(dias.map(([x, e, d]) => [d, Math.abs(e) / semEpoca(x)])) : () => 1;
  const esperado = (x, d) => semEpoca(x) * daEpoca(d);

  // a faixa vem dos erros medidos em relação ao tamanho esperado
  const relativos = dias.map(([x, e, d]) => e / esperado(x, d)).sort((a, b) => a - b);
  const quantil = (p) => relativos[Math.round(p * (relativos.length - 1))];
  return (desacordo) => (existe(desacordo) ? [0.1, 0.9].map((p) => quantil(p) * esperado(desacordo, erros.length)) : null);
}

/** Quanto o erro de um dia costuma ser maior ou menor que o do ano todo. tamanhos: [[dia, erro relativo]] */
function fatorDaEpoca(tamanhos) {
  const geral = media(tamanhos.map(([, r]) => r));
  const prontos = new Map();
  return (d) => {
    const noAno = Math.round(d % 365.25);
    if (!prontos.has(noAno)) {
      let [soma, peso] = [FREIO * geral, FREIO];
      for (const [outro, r] of tamanhos) {
        const longe = Math.abs(noAno - (outro % 365.25));
        const w = Math.exp(-0.5 * (Math.min(longe, 365.25 - longe) / EPOCA) ** 2);
        soma += w * r;
        peso += w;
      }
      prontos.set(noAno, soma / peso / geral);
    }
    return prontos.get(noAno);
  };
}
