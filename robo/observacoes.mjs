// Medições da estação, reunidas em dados/obs/<ano>.json. Vêm de três lugares: as leituras de hora em hora na rede da OMM,
// os CSVs da pasta inmet/ e, por último e valendo mais que os outros, os arquivos anuais do INMET.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { COL, ESTACAO } from '../site/js/config.js';
import { leiturasTransmitidas } from '../site/js/estacao.js';
import { decodificar, dentroDosLimites, lerINMET } from '../site/js/inmet.js';
import { existe, extremos } from '../site/js/numeros.js';
import { csvDoAno, situacaoAno } from './historico.mjs';
import { AGORA, AGORA_H, aviso, espera, gravar, lerJson, semTempo } from './util.mjs';

const PASTA = 'dados/obs';
const REGISTRO = 'dados/inmet-anos.json';
const CONFERIR_A_CADA = 20 * 36e5;
const ehAno = (nome) => /^\d{4}\.json$/.test(nome);
export const anoDe = (hora) => new Date(hora * 36e5).getUTCFullYear();

/** Lê o que já está guardado. Devolve um Map: hora → 11 medidas. */
export async function lerGuardadas() {
  await mkdir(PASTA, { recursive: true });
  const obs = new Map();
  for (const nome of (await readdir(PASTA)).filter(ehAno).sort())
    for (const [hora, ...valores] of await lerJson(`${PASTA}/${nome}`, [])) obs.set(hora, valores);
  return obs;
}

export const emOrdem = (obs) => [...obs].sort((a, b) => a[0] - b[0]);

/**
 * Junta uma leitura às guardadas. Medida vazia nunca apaga outra.
 * @param {boolean} oficial o arquivo anual corrige o que já havia; o resto só preenche o que falta
 * @returns {boolean} se algo mudou
 */
export function juntar(obs, hora, leitura, oficial) {
  const antes = obs.get(hora);
  const nova = dentroDosLimites(leitura);
  if (!antes && nova.every((x) => x === null)) return false;
  const junta = nova.map((x, i) => (oficial ? (x ?? antes?.[i]) : (antes?.[i] ?? x)) ?? null);
  if (antes && junta.every((x, i) => x === antes[i])) return false;
  obs.set(hora, junta);
  return true;
}

/** Arquivos anuais: os antigos são lidos uma vez; o do ano atual e o do anterior, quando o INMET os atualiza. */
async function lerAnuais(incluir) {
  const registro = await lerJson(REGISTRO, {});
  const atual = new Date(AGORA).getUTCFullYear();
  for (let ano = ESTACAO.fundacao; ano <= atual && !semTempo(); ano++) {
    const visto = registro[ano];
    if (visto && (ano < atual - 1 || AGORA - visto.visto < CONFERIR_A_CADA)) continue;
    try {
      const situacao = await situacaoAno(ano);
      if (visto && visto.tam === situacao.tam && visto.data === situacao.data) {
        visto.visto = AGORA;
        continue;
      }
      const { nome, texto } = await csvDoAno(ano, situacao);
      const leituras = nome ? lerINMET(texto).leituras : [];
      for (const [hora, valores] of leituras) incluir(hora, valores, true);
      registro[ano] = { ...situacao, horas: leituras.length, visto: AGORA };
      console.log(`INMET ${ano}: ${leituras.length} horas`);
    } catch (e) {
      aviso(`INMET ${ano}: ${e.message}`);
    }
  }
  await gravar(REGISTRO, `${JSON.stringify(registro, null, 1)}\n`);
}

/** O que toda leitura transmitida traz. A chuva e a radiação dependem do sensor. */
const SEMPRE = Object.values(COL).filter((c) => c !== COL.radiacao && c !== COL.chuva);
/** Horas sem leitura a partir das quais vale avisar na página da execução. */
const MUITO_SILENCIO = 24;

/** Leituras de hora em hora. Só ficam disponíveis por um ou dois dias, então cada execução traz as que faltam. */
async function lerTransmitidas(obs, incluir) {
  const falta = (hora) => !SEMPRE.every((c) => existe(obs.get(hora)?.[c]));
  for (let t = 1; ; t++) {
    try {
      const { leituras, falhas } = await leiturasTransmitidas(falta, process.env.WIS_BASE);
      for (const [hora, valores] of leituras) incluir(hora, valores, false);
      console.log(`leituras transmitidas pela A735: ${leituras.length} horas novas`);
      if (falhas) aviso(`${falhas} leituras transmitidas não puderam ser lidas`);
      const silencio = AGORA_H - extremos(obs.keys())?.[1];
      if (silencio > MUITO_SILENCIO) aviso(`a A735 não transmite há ${silencio} horas`);
      return;
    } catch (e) {
      if (t === 3) return aviso(`leituras transmitidas: ${e.message}`);
      await espera(5e3 * t);
    }
  }
}

async function lerEnviados(incluir) {
  const nomes = (await readdir('inmet').catch(() => [])).filter((n) => /\.(csv|txt)$/i.test(n)).sort();
  for (const nome of nomes) {
    try {
      const { leituras } = lerINMET(decodificar(await readFile(`inmet/${nome}`)));
      for (const [hora, valores] of leituras) incluir(hora, valores, false);
      console.log(`inmet/${nome}: ${leituras.length} horas`);
    } catch (e) {
      aviso(`inmet/${nome} foi ignorado. ${e.message}`);
    }
  }
}

const linhasDoAno = (lista) => `[\n${lista.map(([h, r]) => JSON.stringify([h, ...r])).join(',\n')}\n]\n`;

/** Atualiza as medições e devolve todas em ordem: [[hora, [11 medidas]], …]. */
export async function observacoes() {
  const obs = await lerGuardadas();
  const mudou = new Set();
  const incluir = (hora, leitura, oficial) => {
    if (juntar(obs, hora, leitura, oficial)) mudou.add(anoDe(hora));
  };
  await lerTransmitidas(obs, incluir);
  if (!process.env.SEM_INMET) await lerAnuais(incluir);
  await lerEnviados(incluir);
  const lista = emOrdem(obs);
  for (const ano of mudou) await writeFile(`${PASTA}/${ano}.json`, linhasDoAno(lista.filter(([h]) => anoDe(h) === ano)));
  return lista;
}
