// Anos de El Niño, neutros e de La Niña, e o que cada um costuma trazer aqui. O índice é o RONI, o oficial da NOAA desde fevereiro
// de 2026: a temperatura do Pacífico na região Niño 3.4, em média de 3 meses, comparada com o resto dos trópicos. Sem essa
// comparação, o aquecimento do oceano faria os anos recentes parecerem El Niño.
import { writeFile } from 'node:fs/promises';
import { existe, media } from '../site/js/numeros.js';
import { AGORA, aviso, lerJson } from './util.mjs';

const ARQUIVO = 'dados/longa/roni.json';
const ENDERECO = 'https://www.cpc.ncep.noaa.gov/data/indices/RONI.ascii.txt';
const VALIDADE = 20; // dias
const TRIMESTRES = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ'];
const LIMIAR = 0.5;
const SEGUIDOS = 5;
/** O pico conta de outubro a fevereiro, quando esses eventos chegam ao máximo. */
const MESES_DO_PICO = [9, 10, 11, 0, 1];
/** Anos para cada lado na curva que diz a temperatura esperada para a época. */
const VIZINHANCA = 15;

/** Índice de cada mês, o do meio do trimestre: { desde, v }. Uma vez por mês, busca os valores novos na NOAA. */
export async function lerRoni() {
  const guardado = await lerJson(ARQUIVO, null);
  if (!guardado || AGORA - Date.parse(guardado.lido) < VALIDADE * 864e5) return guardado;
  try {
    const r = await fetch(ENDERECO, { signal: AbortSignal.timeout(20e3) });
    if (!r.ok) throw new Error(r.status);
    const v = [...guardado.v];
    const primeiro = +guardado.desde.slice(0, 4);
    for (const linha of (await r.text()).split('\n')) {
      const [trimestre, ano, valor] = linha.trim().split(/\s+/);
      const mes = TRIMESTRES.indexOf(trimestre);
      if (mes >= 0 && Number.isFinite(+valor)) v[(ano - primeiro) * 12 + mes] = +valor;
    }
    if (v.length < guardado.v.length || v.length > guardado.v.length + 12 || !v.every((x) => Math.abs(x) < 5))
      throw new Error('fora do formato');
    const novo = { ...guardado, lido: new Date(AGORA).toISOString().slice(0, 10), v };
    await writeFile(ARQUIVO, JSON.stringify(novo));
    return novo;
  } catch (e) {
    aviso(`RONI: ${e.message}`);
    return guardado;
  }
}

/**
 * Tipo de cada ano, de julho a junho: −3 a −1 (La Niña intensa a fraca), 0 (neutro), 1 a 3 (El Niño fraco a intenso).
 * Vale o critério da NOAA: 0,5 °C ou mais em 5 trimestres seguidos. A força é a do pico: fraco até 1, moderado até 1,5.
 * @returns {Map<number, { tipo: number, pico: number }>} pelo ano em que começa
 */
export function classificar({ desde, v }) {
  const primeiro = +desde.slice(0, 4);
  const evento = Array(v.length).fill(false);
  for (const sinal of [1, -1])
    for (let a = 0; a < v.length; a++) {
      let b = a;
      while (b < v.length && sinal * v[b] >= LIMIAR) b++;
      if (b - a >= SEGUIDOS) evento.fill(true, a, b);
      a = Math.max(a, b);
    }
  const anos = new Map();
  for (let ano = primeiro; (ano - primeiro) * 12 + 9 < v.length; ano++) {
    const meses = MESES_DO_PICO.map((m) => (ano - primeiro + (m < 6 ? 1 : 0)) * 12 + m).filter((i) => i < v.length);
    const i = meses.reduce((maior, j) => (Math.abs(v[j]) > Math.abs(v[maior]) ? j : maior));
    const forca = Math.abs(v[i]);
    anos.set(ano, { tipo: evento[i] ? Math.sign(v[i]) * (forca < 1 ? 1 : forca < 1.5 ? 2 : 3) : 0, pico: v[i] });
  }
  return anos;
}

/** Valor esperado em cada posição: reta local, com peso maior para o que está perto. */
export function esperado(valores, largura) {
  return valores.map((_, x) => {
    let [w, wx, wy, wxx, wxy] = [0, 0, 0, 0, 0];
    for (let j = Math.max(0, x - largura + 1); j < Math.min(valores.length, x + largura); j++) {
      const p = (1 - (Math.abs(j - x) / largura) ** 3) ** 3;
      w += p;
      wx += p * j;
      wy += p * valores[j];
      wxx += p * j * j;
      wxy += p * j * valores[j];
    }
    const b = (w * wxy - wx * wy) / (w * wxx - wx * wx);
    return (wy + b * (x * w - wx)) / w;
  });
}

/**
 * Temperatura e chuva de cada ano, de julho a junho. A temperatura é comparada com a esperada para a época: sem isso, os El Niños
 * recentes pareceriam quentes só pelo aquecimento. A chuva é comparada com o normal de 1991 a 2020.
 * @param meses { 'AAAA-MM': [máxima, mínima, chuva] }, sem buracos
 * @param normal [máxima, mínima, chuva] de cada mês
 */
export function porTipoDeAno({ meses, normal, roni }) {
  const nomes = Object.keys(meses).sort();
  const lugar = new Map(nomes.map((mes, i) => [mes, i]));
  const desvio = (k) => nomes.map((mes) => meses[mes][k] - normal[+mes.slice(5) - 1][k]);
  const semTendencia = (k) => {
    const d = desvio(k);
    const e = esperado(d, VIZINHANCA * 12);
    return d.map((x, i) => x - e[i]);
  };
  const [max, min] = [semTendencia(0), semTendencia(1)];
  const chuva = (mm) => {
    const caiu = mm.reduce((s, i) => s + meses[nomes[i]][2], 0);
    const comum = mm.reduce((s, i) => s + normal[+nomes[i].slice(5) - 1][2], 0);
    return Math.round((100 * caiu) / comum - 100);
  };
  const doisDigitos = (x) => +x.toFixed(2);
  const anos = [];
  let atual = null;
  for (const [ano, { tipo, pico }] of classificar(roni)) {
    const doze = Array.from({ length: 12 }, (_, i) => {
      const m = (i + 6) % 12;
      return lugar.get(`${ano + (m < 6 ? 1 : 0)}-${String(m + 1).padStart(2, '0')}`);
    }).filter(existe);
    if (!doze.length) continue;
    const linha = {
      ano,
      tipo,
      pico: doisDigitos(pico),
      max: doisDigitos(media(doze.map((i) => max[i]))),
      min: doisDigitos(media(doze.map((i) => min[i]))),
      mm: chuva(doze),
      inverno: doze.length >= 3 ? chuva(doze.slice(0, 3)) : null,
    };
    if (doze.length === 12) anos.push(linha);
    else atual = { ...linha, meses: doze.length };
  }
  return { anos, atual, indice: roni.v.at(-1), ate: mesDoIndice(roni) };
}
const mesDoIndice = ({ desde, v }) => {
  const n = +desde.slice(0, 4) * 12 + v.length - 1;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
};
