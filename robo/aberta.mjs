// previsao.json: a previsão e os alertas num endereço fixo, com os textos prontos, para outros aplicativos lerem.
// O Signal usa este arquivo. Mudar o nome ou o sentido de um campo exige outro número em "formato"; campo novo, não.
import { arredondarChance, escreverAviso } from '../site/js/avisos.js';
import { ESTACAO, VERSAO } from '../site/js/config.js';
import { comMedicoes } from '../site/js/dodia.js';
import { existe } from '../site/js/numeros.js';
import { deIso, partes } from '../site/js/tempo.js';

export const ENDERECO = 'https://vinitdrk.github.io/a735/';
const umaCasa = (x) => (existe(x) ? +x.toFixed(1) : null);

/**
 * @param previsao o que a aba Previsão usa
 * @param normal [máxima, mínima] de cada mês do ano
 */
export function previsaoAberta(previsao, normal) {
  const normalDe = (dia) => normal?.[partes(deIso(dia)).mes] ?? null;
  const [hoje] = previsao.prox;
  const medidas = comMedicoes(previsao.dodia, { max: hoje?.max?.v, min: hoje?.min?.v });
  const prox = previsao.prox.map((p, k) => (k || !medidas ? p : { ...p, max: medidas.max ?? p.max, min: medidas.min ?? p.min }));
  const dias = prox.flatMap((p, k) => {
    if (!p.max || !p.min) return [];
    const n = normalDe(p.dia);
    return {
      dia: p.dia,
      max: umaCasa(p.max.v),
      min: umaCasa(p.min.v),
      // em que caem 8 de cada 10 dias
      faixaMax: p.max.faixa?.map(umaCasa) ?? null,
      faixaMin: p.min.faixa?.map(umaCasa) ?? null,
      // até que hora de hoje as medições da estação já entraram na conta
      ...(!k && (medidas?.max || medidas?.min) && { medidoAte: medidas.ate }),
      normalMax: umaCasa(n?.[0]),
      normalMin: umaCasa(n?.[1]),
      chanceDeChuva: arredondarChance(p.chuva?.[3]),
      mm: p.chuva?.[2] ?? null,
    };
  });
  const avisos = (previsao.avisos || []).flatMap((a) => {
    const [de, ate, pico] = [a.de, a.ate, a.pico].map((k) => prox[k]);
    if (!de || !ate || !pico?.max || !pico.min) return [];
    const texto = escreverAviso(a, { dia: +pico.dia.slice(8), max: pico.max.v, min: pico.min.v }, normalDe(pico.dia));
    if (!texto) return [];
    const { titulo, nivel, nome, cor } = texto;
    return {
      tipo: a.tipo,
      nivel,
      nome,
      cor,
      titulo,
      de: de.dia,
      ate: ate.dia,
      pico: pico.dia,
      texto: texto.texto,
      acerto: `${texto.acerto} ${texto.comum}`.trim(),
    };
  });
  return {
    formato: 1,
    versao: VERSAO,
    atualizada: new Date(previsao.em).toISOString(),
    local: { nome: 'José Bonifácio, SP', estacao: ESTACAO.codigo, lat: ESTACAO.lat, lon: ESTACAO.lon },
    fonte: `${ENDERECO}#previsao`,
    creditos: 'INMET e Open-Meteo (CC BY 4.0)',
    nota: 'Previsão e alertas automáticos, não oficiais. Para tempo severo, consulte o INMET e a Defesa Civil.',
    dias,
    avisos,
  };
}
