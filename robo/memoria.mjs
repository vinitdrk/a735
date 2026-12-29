// O que se sabia dos erros de um modelo em cada data do passado: uma média em que os dias recentes valem mais.
import { existe } from '../site/js/numeros.js';

/** Quanto um dia vale em relação ao seguinte: em 70 dias, metade. */
export const MEMORIA = 0.99;
/** Dias até o ERA5 de uma data ficar disponível. */
export const ATRASO_ERA = 6;

/**
 * Quando cada valor real passa a ser conhecido: o da estação, no dia seguinte; o do ERA5, 6 dias depois.
 * @returns {number[][]} chegam[u]: os dias que ficam conhecidos no dia u, de 0 a nd
 */
export function chegadas(estacao, era, nd) {
  const chegam = Array.from({ length: nd + 1 }, () => []);
  for (let j = 0; j < nd; j++) {
    if (existe(estacao[j])) chegam[j + 1].push(j);
    else if (existe(era?.[j])) chegam[j + ATRASO_ERA]?.push(j);
  }
  return chegam;
}

/**
 * Média de um valor diário até cada data, só com o que já se conhecia nela.
 * @param valores valor de cada dia, NaN onde falta
 * @param chegam o que chegadas() devolve
 * @returns media[u] é a média conhecida no dia u; dias[u], de quantos dias ela veio
 */
export function lembrar(valores, chegam) {
  const media = new Float64Array(chegam.length).fill(NaN);
  const dias = new Uint16Array(chegam.length);
  let soma = 0;
  let total = 0;
  let n = 0;
  chegam.forEach((novos, u) => {
    soma *= MEMORIA;
    total *= MEMORIA;
    for (const j of novos) {
      if (!existe(valores[j])) continue;
      const peso = MEMORIA ** (u - 1 - j);
      soma += peso * valores[j];
      total += peso;
      n++;
    }
    if (n) media[u] = soma / total;
    dias[u] = n;
  });
  return { media, dias };
}
