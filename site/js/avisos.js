// Os alertas em palavras. Quem escreve é o site, na página e na imagem, e o robô, no arquivo que outros aplicativos leem.
import { diferenca, existe, numero } from './numeros.js';

// Com uma casa: arredondados, 38,8 e 32,2 viram 39 e 32, e o alerta laranja parece ter chegado aos 7 °C do vermelho.
const graus = (x) => `${numero(x, 1)}\u00a0°C`;
/** Do mais brando ao mais grave, com os mesmos nomes do Signal. aviso.nivel começa em 1. */
export const NIVEIS = ['amarelo', 'laranja', 'vermelho', 'roxo'];
export const NOMES = ['Aviso', 'Alerta', 'Alerta grave', 'Alerta extremo'];

const TITULO = {
  calor: ({ dias, depois }) => (depois ? 'Calor persistente' : dias >= 5 ? 'Onda de calor' : 'Calor fora do normal'),
  frio: () => 'Frio fora do normal',
  geada: () => 'Risco de geada',
  queda: () => 'Queda de temperatura',
  subida: () => 'Subida de temperatura',
  chuva: () => 'Chuva forte',
  acumulado: () => 'Chuva acumulada',
  temporal: () => 'Possibilidade de temporal',
  seco: ({ nivel }) => (nivel >= 3 ? 'Ar muito seco' : 'Ar seco'),
};
/** null para um tipo de alerta que esta versão não conhece */
export const tituloDe = (a) => TITULO[a.tipo]?.(a) ?? null;

/** Explicação. a é o alerta como o robô o calcula; p, o dia mais forte { dia do mês, max, min }; n, [máxima, mínima] normais. */
const TEXTO = {
  calor: (a, p, n) =>
    [
      `Máxima de até ${graus(p.max)}${n ? `, ${graus(diferenca(p.max, n[0]))} acima do normal` : ''}.`,
      a.depois && 'A onda perde força, mas a máxima ainda não volta ao normal.',
      a.total && `${a.quantos} de ${a.total} modelos preveem 5\u00a0°C ou mais acima do normal.`,
      a.dias > a.jaFaz && a.jaFaz > 0 && `Já dura ${a.jaFaz} ${a.jaFaz === 1 ? 'dia' : 'dias'} e deve completar ${a.dias}.`,
    ]
      .filter(Boolean)
      .join(' '),
  frio: (a, p, n) => `Mínima de ${graus(p.min)} e máxima de ${graus(p.max)}, com normal de ${graus(n?.[1])} e ${graus(n?.[0])}.`,
  geada: (a, p) => `Mínima de ${graus(p.min)} na estação. Na relva costuma fazer uns 4\u00a0°C a menos.`,
  queda: (a, p) => `A máxima cai ${graus(-a.valor)} em dois dias e chega a ${graus(p.max)}.`,
  subida: (a, p) => `A máxima sobe ${graus(a.valor)} em dois dias e chega a ${graus(p.max)}.`,
  chuva: (a) =>
    `${a.quantos} de ${a.total} modelos preveem ${a.limite}\u00a0mm ou mais no mesmo dia. O mais chuvoso prevê ${numero(a.valor, 0)}\u00a0mm.`,
  acumulado: (a, p) =>
    `${a.quantos} de ${a.total} modelos somam ${a.limite}\u00a0mm ou mais em ${a.ate - a.de + 1} dias. ` +
    (a.numDia
      ? `Só no dia ${p.dia}, ${a.numDia.quantos} de ${a.numDia.total} preveem ${a.numDia.limite}\u00a0mm ou mais.`
      : `O mais chuvoso deve ser o dia ${p.dia}.`),
  temporal: (a) => `A maioria dos modelos prevê chuva, com rajadas em torno de ${Math.floor(a.valor)}\u00a0km/h.`,
  seco: (a) => `A umidade cai a cerca de ${numero(a.valor, 0)}% à tarde.`,
};

/** @returns {{titulo, texto, acerto, comum, nivel, nome, cor}|null} null para um tipo de alerta que esta versão não conhece */
export function escreverAviso(a, p, n) {
  const titulo = tituloDe(a);
  if (!titulo) return null;
  return {
    titulo,
    texto: TEXTO[a.tipo](a, p, n).trim(),
    acerto: existe(a.acerto)
      ? `Alertas assim acertam cerca de ${a.acerto}% das vezes.`
      : 'Ainda há poucos casos para medir o acerto.',
    comum: existe(a.comum) ? `Acontece em ${Math.max(1, a.comum)}% dos dias.` : '',
    nivel: a.nivel || 1,
    nome: NOMES[(a.nivel || 1) - 1],
    cor: NIVEIS[(a.nivel || 1) - 1],
  };
}

/** Chance de chuva em passos de 5%: a conta não é mais precisa que isso. Nunca promete 0 nem 100. */
export const arredondarChance = (x) => (existe(x) ? Math.min(95, Math.max(5, Math.round(x / 5) * 5)) : null);
