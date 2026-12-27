// Leitor dos arquivos do INMET: tabela da estação (CSV ou colada), arquivo anual e BDMEP.
import { COL, ESTACAO, N_COLUNAS } from './config.js';

const semAcento = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
const semAspas = (s) => (s ?? '').replace(/"/g, '').trim();

/** Texto do INMET em número. "////", "null" e -9999 querem dizer que não há leitura. */
export function lerNumero(texto) {
  const s = semAspas(texto).replace(',', '.');
  if (!s || /null|nan/i.test(s)) return null;
  const x = +s;
  return Number.isFinite(x) && x > -9000 ? x : null;
}

const IGNORAR = -1;
/** A que coluna da leitura guardada corresponde um título do cabeçalho. */
function coluna(titulo) {
  const t = semAcento(titulo.replace(/"/g, ''));
  const extremo = /MAX/.test(t) ? 1 : /MIN/.test(t) ? 2 : 0;
  if (/^\s*DATA/.test(t)) return 'data';
  if (/^\s*HORA/.test(t)) return 'hora';
  if (/PRECIP|CHUVA/.test(t)) return 10;
  if (/RADIA/.test(t)) return 9;
  if (/RAJ/.test(t)) return 8;
  if (/VENTO/.test(t)) return /DIR/.test(t) ? 7 : 6;
  if (/ORVALHO/.test(t)) return extremo ? IGNORAR : 4;
  if (/PRESS/.test(t)) return extremo || /MAR/.test(t) ? IGNORAR : 5;
  if (/UMI/.test(t)) return extremo ? IGNORAR : 3;
  if (/TEMP/.test(t) && !/CPU|BATER/.test(t)) return extremo;
  return IGNORAR;
}

/** Ordem das colunas da tabela do site do INMET, usada quando o texto vem sem cabeçalho aproveitável. */
const TABELA = ['data', 'hora', 0, 1, 2, 3, -1, -1, 4, -1, -1, 5, -1, -1, 6, 7, 8, 9, 10];

function mapaDoCabecalho(campos) {
  const c = campos.map(coluna);
  if (!c.includes('data') || !c.includes('hora') || c.length < 5) return undefined;
  return c.filter((x) => x === 0).length === 1 ? c : null;
}

function lerData(texto) {
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(texto) || /^(\d{2})\/(\d{2})\/(\d{4})/.exec(texto);
  if (!m) return null;
  return m[1].length === 4 ? Date.UTC(m[1], m[2] - 1, m[3]) : Date.UTC(m[3], m[2] - 1, m[1]);
}

/** "0300", "03:00" e "300 UTC" são 3 horas. */
function lerHora(texto) {
  if (/:/.test(texto)) return parseInt(texto, 10);
  const x = parseInt(texto.replace(/\D/g, '') || '0', 10);
  return x >= 100 ? Math.floor(x / 100) : x;
}

const separador = (linhas) => [';', '\t'].find((s) => linhas.some((l) => l.includes(s))) || ',';

/**
 * A tabela do site do INMET não diz de que estação é, mas a pressão denuncia a altitude: na A735 a mediana de um dia
 * ficou entre 956 e 978 hPa em 19 anos. Sem isso, um CSV de outra cidade estragaria as medições sem ninguém ver.
 */
const PRESSAO_TIPICA = [957, 979];
function conferirPressao(leituras) {
  const pressoes = leituras
    .map(([, v]) => v[COL.pressao])
    .filter((x) => x !== null)
    .sort((a, b) => a - b);
  if (pressoes.length < 24) return;
  const mediana = pressoes[pressoes.length >> 1];
  if (mediana >= PRESSAO_TIPICA[0] && mediana <= PRESSAO_TIPICA[1]) return;
  throw Error(
    `Este arquivo parece ser de outra estação: a pressão típica nele é ${Math.round(mediana)} hPa, e na ${ESTACAO.codigo} fica perto de 966.`,
  );
}

/**
 * Lê um texto do INMET.
 * @returns {{leituras: [number, (number|null)[]][], faltando: string[]}} hora em UTC e as 11 medidas
 */
export function lerINMET(texto) {
  const linhas = texto
    .replace(/^\ufeff/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const cabecalho = semAcento(linhas.slice(0, 12).join('\n'));
  const estacao = /COD(?:IGO|\.)?[^;:\n]*[;:]+\s*"?([A-Z]\d{3})/i.exec(cabecalho)?.[1];
  if (estacao && estacao !== ESTACAO.codigo) throw Error(`Este arquivo é da estação ${estacao}, não da ${ESTACAO.codigo}.`);

  const sep = separador(linhas);
  const leituras = [];
  const presentes = new Set();
  let mapa = null;
  for (const linha of linhas) {
    const campos = linha.split(sep).map(semAspas);
    const data = lerData(campos[0]);
    if (data === null) {
      const novo = mapaDoCabecalho(campos);
      if (novo !== undefined) mapa = novo;
      continue;
    }
    const colunas = mapa && Math.abs(mapa.length - campos.length) < 2 ? mapa : TABELA;
    const valores = Array(N_COLUNAS).fill(null);
    colunas.forEach((c, i) => {
      if (typeof c !== 'number' || c === IGNORAR) return;
      const x = lerNumero(campos[i]);
      if (x === null) return;
      valores[c] = x;
      presentes.add(c);
    });
    if (valores.some((x) => x !== null)) leituras.push([data / 36e5 + lerHora(campos[colunas.indexOf('hora')] || ''), valores]);
  }
  if (!leituras.length) throw Error('Não encontrei leituras nesse conteúdo. Confira se é o CSV da tabela da estação.');
  if (!estacao) conferirPressao(leituras);
  const principais = [
    [0, 'temperatura'],
    [8, 'rajada'],
    [10, 'chuva'],
    [9, 'radiação'],
  ];
  return { leituras, faltando: principais.filter(([c]) => !presentes.has(c)).map(([, nome]) => nome) };
}

/** Faixa possível de cada medida. Fora dela é defeito do sensor. */
const LIMITES = [
  [-6, 46],
  [-6, 46],
  [-6, 46],
  [4, 100],
  [-25, 32],
  [900, 1000],
  [0, 60],
  [0, 360],
  [0, 70],
  [-20, 5000],
  [0, 150],
];
export const dentroDosLimites = (valores) =>
  valores.map((x, i) => (x != null && x >= LIMITES[i][0] && x <= LIMITES[i][1] ? x : null));

/** O INMET usa tanto UTF-8 quanto Windows-1252. */
export function decodificar(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
