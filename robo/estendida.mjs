// Previsão estendida, do 9º ao 15º dia. Usa a receita do último dia da previsão principal (combina.mjs) e puxa o resultado para o
// normal, cada vez mais, porque os modelos vão perdendo a noção do dia.
//
// Teste com as rodadas inteiras de quatro modelos (IFS, AIFS, GFS e AIGFS) de maio a dezembro de 2026, que o Open-Meteo guarda:
//   dias antes          8     9     10    11    12    13    14
//   erro da máxima     2,3   2,4   2,5   2,7   2,9   2,9   3,1   repetir o normal: 3,2
//   erro da mínima     1,6   1,7   1,7   2,0   2,0   2,0   2,1   repetir o normal: 2,1
// As médias de cenários (WeatherNext 3 e AIFS conjunto) não têm rodadas guardadas e ficaram fora do teste. No 7º dia elas erram
// menos que os quatro, então o erro de verdade deve ser um pouco menor.
import { existe } from '../site/js/numeros.js';
import { deIso, iso, partes } from '../site/js/tempo.js';

/** Quanto do desvio previsto se mantém em cada dia, do 9º ao 15º. O resto vira normal. */
export const FICA = [0.9, 0.85, 0.8, 0.65, 0.55, 0.5, 0.45];
/** Largura da faixa em relação à de quem só soubesse a época do ano. Assim ela conteve 8 de cada 10 dias no teste. */
const LARGURA = [0.8, 0.87, 0.92, 1, 1.05, 1.05, 1.05];
/** Dias do ano, para cada lado, que contam como a mesma época. */
const EPOCA = 30;
const MIN_DIAS = 60;

const umaCasa = (x) => +x.toFixed(1);

/** O normal de um dia, entre o do meio de um mês e o do meio do seguinte: sem isso ele daria um salto na virada do mês. */
export function normalDoDia(normal, dia) {
  const { ano, mes, dia: doMes } = partes(dia);
  const meio = (m) => deIso(`${ano + Math.floor(m / 12)}-${String((((m % 12) + 12) % 12) + 1).padStart(2, '0')}-15`);
  const a = doMes < 15 ? mes - 1 : mes;
  const parte = (dia - meio(a)) / (meio(a + 1) - meio(a));
  const de = (m) => normal[((m % 12) + 12) % 12];
  return de(a).map((x, i) => x + parte * (de(a + 1)[i] - x));
}

/** Entre que desvios do normal caíram 8 de cada 10 dias desta época do ano, desde o começo da estação. */
function faixaDaEpoca(serie, d0, dia, doNormal) {
  const noAno = (d) => (d - deIso(`${partes(d).ano}-01-01`)) % 365;
  const alvo = noAno(dia);
  const desvios = [];
  serie.forEach((x, i) => {
    const longe = Math.abs(noAno(d0 + i) - alvo);
    if (existe(x) && Math.min(longe, 365 - longe) <= EPOCA) desvios.push(x - doNormal(d0 + i));
  });
  if (desvios.length < MIN_DIAS) return null;
  desvios.sort((a, b) => a - b);
  return [0.1, 0.9].map((p) => desvios[Math.round(p * (desvios.length - 1))]);
}

/**
 * Quanto deve chover no total destes dias, em mm. Por dia não vale a pena dizer: no teste, do 9º ao 14º dia, a previsão de mm de
 * cada dia errou mais (2,5 a 2,9) do que dizer zero todos os dias (2,5 a 2,6). A soma, puxada pela metade para o normal, errou
 * 10,5 mm, contra 11,5 de repetir o normal, com 15,5 de chuva em média.
 * @param porDia mm previstos por cada modelo, em cada dia: [{ modelo: mm }]
 */
export function somarChuva({ porDia, primeiro, normal }) {
  const MIN_MODELOS = 3;
  let [previsto, comum] = [0, 0];
  for (const [i, modelos] of porDia.entries()) {
    const mm = Object.values(modelos).filter(existe);
    if (mm.length < MIN_MODELOS) return null;
    previsto += mm.reduce((s, x) => s + x, 0) / mm.length;
    comum += normal[partes(primeiro + i).mes][2] / 30.4;
  }
  return porDia.length ? { mm: Math.round((previsto + comum) / 2), normal: Math.round(comum), dias: porDia.length } : null;
}

/**
 * @param dias dias[i] = { max, min, chance }, do 9º em diante, como saem da receita do último dia da previsão principal; null onde
 *   faltaram modelos
 * @param primeiro o 9º dia
 * @param piso { max, min }: quanto a faixa do 8º dia abre para cada lado. A de um dia mais distante nunca é mais estreita
 * @param medido { max, min, chuva } de cada dia desde d0, NaN onde a estação não mediu
 * @param normal [máxima, mínima, ...] de cada mês
 * @returns [{ dia, max: { v, faixa }, min: { v, faixa }, chuva: % }], até o último dia em que há modelos bastantes
 */
export function estender({ dias, primeiro, piso, medido, d0, normal }) {
  const saida = [];
  const comChuva = Array.from({ length: 12 }, () => [0, 0]);
  medido.chuva.forEach((mm, i) => {
    if (!existe(mm)) return;
    const conta = comChuva[partes(d0 + i).mes];
    conta[0] += mm >= 1;
    conta[1]++;
  });
  for (const [i, previsto] of dias.entries()) {
    const dia = primeiro + i;
    if (!existe(previsto.max) || !existe(previsto.min)) break;
    const linha = { dia: iso(dia) };
    ['max', 'min'].forEach((v, qual) => {
      const comum = normalDoDia(normal, dia)[qual];
      const valor = comum + FICA[i] * (previsto[v] - comum);
      const faixa = faixaDaEpoca(medido[v], d0, dia, (d) => normalDoDia(normal, d)[qual]);
      const [menos, mais] = piso?.[v] ?? [0, 0];
      const abre = faixa && [Math.min(menos, LARGURA[i] * faixa[0]), Math.max(mais, LARGURA[i] * faixa[1])];
      linha[v] = { v: umaCasa(valor), faixa: abre && abre.map((x) => umaCasa(valor + x)) };
    });
    const [choveu, de] = comChuva[partes(dia).mes];
    const comum = de >= MIN_DIAS ? choveu / de : null;
    linha.chuva =
      existe(previsto.chance) && existe(comum) ? Math.round(100 * (comum + FICA[i] * (previsto.chance - comum))) : null;
    saida.push(linha);
  }
  return saida;
}
