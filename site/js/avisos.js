// Os avisos em palavras. Quem escreve é o site, na página e na imagem, e o robô, no arquivo que outros aplicativos leem.
import { existe, numero } from './numeros.js';

// Com uma casa: arredondados, 38,8 e 32,2 viram 39 e 32, e o aviso laranja parece ter chegado aos 7 °C do vermelho.
const graus = (x) => `${numero(x, 1)}\u00a0°C`;
/** Do mais brando ao mais grave. aviso.nivel começa em 1. */
export const NIVEIS = ['amarelo', 'laranja', 'vermelho', 'roxo'];

/** Título e explicação. a é o aviso como o robô o calcula; p, o dia mais forte { dia do mês, max, min }; n, [máxima, mínima] normais. */
const TEXTO = {
  calor: (a, p, n) => [
    a.dias >= 5 ? 'Onda de calor' : 'Calor fora do normal',
    `Máxima de até ${graus(p.max)}` +
      (n ? `, ${graus(p.max - n[0])} acima do normal de ${graus(n[0])}. ` : '. ') +
      (a.total ? `${a.quantos} de ${a.total} modelos preveem 5\u00a0°C ou mais acima do normal. ` : '') +
      (a.dias > a.jaFaz && a.jaFaz > 0
        ? `O calor já dura ${a.jaFaz} ${a.jaFaz === 1 ? 'dia' : 'dias'} e deve completar ${a.dias}.`
        : ''),
  ],
  frio: (a, p, n) => [
    'Frio fora do normal',
    `Mínima de ${graus(p.min)} e máxima de ${graus(p.max)}, com normal de ${graus(n?.[1])} e ${graus(n?.[0])}.`,
  ],
  geada: (a, p) => [
    'Risco de geada',
    `Mínima de ${graus(p.min)} na estação. Rente ao chão costuma fazer uns 4\u00a0°C a menos, o que já pode gelar a relva.`,
  ],
  queda: (a, p) => ['Queda de temperatura', `A máxima cai ${graus(-a.valor)} em dois dias e chega a ${graus(p.max)}.`],
  subida: (a, p) => ['Esquenta rápido', `A máxima sobe ${graus(a.valor)} em dois dias e chega a ${graus(p.max)}.`],
  chuva: (a) => [
    'Chuva forte',
    `${a.quantos} de ${a.total} modelos preveem ${a.limite}\u00a0mm ou mais no mesmo dia. O mais chuvoso prevê ${numero(a.valor, 0)}\u00a0mm.`,
  ],
  acumulado: (a, p) => [
    'Chuva acumulada',
    `${a.quantos} de ${a.total} modelos somam ${a.limite}\u00a0mm ou mais em ${a.ate - a.de + 1} dias. ` +
      (a.numDia
        ? `Só no dia ${p.dia}, ${a.numDia.quantos} de ${a.numDia.total} preveem ${a.numDia.limite}\u00a0mm ou mais.`
        : `O mais chuvoso deve ser o dia ${p.dia}.`),
  ],
  temporal: (a) => [
    'Temporal possível',
    `A maioria dos modelos prevê chuva, com rajadas em torno de ${Math.floor(a.valor)}\u00a0km/h.`,
  ],
  seco: (a) => [a.nivel >= 3 ? 'Ar muito seco' : 'Ar seco', `A umidade cai a cerca de ${numero(a.valor, 0)}% à tarde.`],
};

/** @returns {{titulo, texto, acerto, comum, nivel, cor}|null} null para um tipo de aviso que esta versão não conhece */
export function escreverAviso(a, p, n) {
  if (!TEXTO[a.tipo]) return null;
  const [titulo, texto] = TEXTO[a.tipo](a, p, n);
  return {
    titulo,
    texto: texto.trim(),
    acerto: existe(a.acerto)
      ? `Avisos assim se confirmaram em cerca de ${a.acerto}% das vezes.`
      : 'Ainda há poucos casos para medir o acerto.',
    comum: existe(a.comum) ? `É algo que acontece em ${Math.max(1, a.comum)}% dos dias.` : '',
    nivel: a.nivel || 1,
    cor: NIVEIS[(a.nivel || 1) - 1],
  };
}

/** Chance de chuva em passos de 5%: a conta não é mais precisa que isso. Nunca promete 0 nem 100. */
export const arredondarChance = (x) => (existe(x) ? Math.min(95, Math.max(5, Math.round(x / 5) * 5)) : null);
