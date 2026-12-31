// Previsões do Open-Meteo. Cada dia previsto fica em dados/dias/<data>.json:
// { em: hora da última coleta completa, v: { variável: { modelo: { antecedência: [24 valores] } } } }
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { AIFS_CONJUNTO, ANTECEDENCIAS, APIS, ESTACAO, INICIO_PREVISOES, MODELOS, SEM_RAJADA, WN3 } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';
import { deIso, diaDe, inicioDoDia, iso } from '../site/js/tempo.js';
import { crivo } from './crivo.mjs';
import { RESUMOS, resumirDia } from './dia.mjs';
import { AGORA_H, aviso, buscarJson, espera, gravar, lerJson, semTempo } from './util.mjs';

const PASTA = 'dados/dias';
const ANTIGAS = process.env.OM_BASE || 'https://previous-runs-api.open-meteo.com';
const CONJUNTOS = process.env.ENS_BASE || 'https://ensemble-api.open-meteo.com';
const PONTO = `latitude=${ESTACAO.lat}&longitude=${ESTACAO.lon}&elevation=${ESTACAO.alt}&timezone=America%2FSao_Paulo&timeformat=unixtime`;

/** Rodada mais velha que isso (em horas) não entra na previsão combinada. */
export const RODADA_VELHA = 36;
/** Faltando no máximo dois modelos, a coleta conta como completa. */
export const BASTANTE = MODELOS.length - 2;
export const DIAS_POR_CONSULTA = 30;

/** O normal é responder em 5 segundos. Às vezes uma consulta trava, e insistir em outra é mais rápido que esperar por ela. */
const CURTA = { tentativas: 3, limite: 25e3 };
/** Meses de uma vez demoram mais. */
const DEMORADA = { tentativas: 4, limite: 120e3 };

async function pedir(parametros, rota = `${ANTIGAS}/v1/forecast`, paciencia = CURTA) {
  const { json, cabecalho } = await buscarJson(`${rota}?${PONTO}&${parametros}`, { ...paciencia, valido: (j) => j?.hourly });
  // respeita o limite por minuto que o serviço informa
  const resta = cabecalho('x-ratelimit-remaining');
  if (resta && resta < 1.5 * cabecalho('x-ratelimit-cost')) {
    const ate = cabecalho('x-ratelimit-reset') * 1e3 - Date.now();
    await espera(Math.min(61e3, Math.max(0, ate) + 1e3));
  }
  return json.hourly;
}

/* ---------- arquivos por dia ---------- */
const abertos = new Map();
const caminho = (dia) => `${PASTA}/${iso(dia)}.json`;

async function abrir(dia) {
  if (!abertos.has(dia)) abertos.set(dia, { em: 0, v: {}, ...(await lerJson(caminho(dia), {})), mudou: false });
  return abertos.get(dia);
}

function guardar(D, dia, hora, api, modelo, antecedencia, valor) {
  const serie = (((D.v[api] ??= {})[modelo] ??= {})[antecedencia] ??= Array(24).fill(null));
  const i = hora - inicioDoDia(dia);
  if (serie[i] === valor) return;
  serie[i] = valor;
  D.mudou = true;
}

/** A previsão de um dia é definitiva quando foi coletada pelo menos 36 horas depois de ele terminar. */
const definitiva = (dia, em) => em >= inicioDoDia(dia) + 60;

/** Anota a coleta completa. Se nenhum valor mudou e o dia não virou definitivo, deixa o arquivo como está. */
function carimbar(D, dia) {
  if (!D.mudou && D.em && definitiva(dia, D.em) === definitiva(dia, AGORA_H)) return;
  D.em = AGORA_H;
  D.mudou = true;
}

/** Uma série por linha, para as diferenças entre versões ficarem pequenas no repositório. */
function escrever({ em, v }) {
  const grupo = (objeto, valor) =>
    Object.entries(objeto)
      .map(([k, x]) => `${JSON.stringify(k)}:${valor(x)}`)
      .join(',\n');
  const modelos = (ms) => `{\n${grupo(ms, (ls) => `{\n${grupo(ls, JSON.stringify)}}`)}}`;
  return `{"em":${em},"v":{\n${grupo(v, modelos)}\n}}\n`;
}

export async function gravarDias() {
  await mkdir(PASTA, { recursive: true });
  for (const [dia, D] of abertos) if (D.mudou) await writeFile(caminho(dia), escrever(D));
  abertos.clear();
}

/** Percorre os dias guardados em ordem: [dia, {em, v}]. */
export async function* diasGuardados() {
  const nomes = (await readdir(PASTA)).filter((n) => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort();
  for (const nome of nomes) yield [deIso(nome.slice(0, 10)), await lerJson(`${PASTA}/${nome}`, null)];
}

export const faltaDefinitiva = async (dia) => !definitiva(dia, (await lerJson(caminho(dia), { em: 0 })).em);

/* ---------- coleta ---------- */
const nomeNaApi = (api, antecedencia) => (antecedencia ? `${api}_previous_day${antecedencia}` : api);
const HORARIAS = APIS.flatMap((api) => ANTECEDENCIAS.map((l) => nomeNaApi(api, l))).join(',');

/**
 * Previsões do mesmo dia para depois de amanhã em diante: a rodada atual, que muda a cada execução.
 * Vão para o site, mas não para o repositório, que cresceria à toa. Map: dia → { variável: { modelo: { 0: [24 valores] } } }
 */
export const futuras = new Map();
function guardarFutura(dia, hora, api, modelo, valor, onde = futuras) {
  if (!onde.has(dia)) onde.set(dia, {});
  const serie = (((onde.get(dia)[api] ??= {})[modelo] ??= {})[0] ??= Array(24).fill(null));
  serie[hora - inicioDoDia(dia)] = valor;
}

/** O mesmo, para os dias que só a previsão estendida usa. */
const longe = new Map();
/** Dias da previsão principal e, contando com eles, da estendida. */
export const DIAS = 8;
export const DIAS_ESTENDIDA = 15;
/** Modelos que passam do 8º dia. O GEM e o GSM param no 10º. */
const LONGOS = [
  WN3,
  AIFS_CONJUNTO,
  'ecmwf_ifs',
  'ecmwf_aifs025_single',
  'gfs_seamless',
  'ncep_aigfs025',
  'gem_seamless',
  'jma_seamless',
];
/** No 15º dia a rodada do ECMWF das 0Z termina às 21h daqui: o que falta não muda a máxima nem a mínima. */
const HORAS_LONGE = 20;

const JUNTAS = 4;
/** Pede algumas consultas ao mesmo tempo. @returns {Map} item → promessa; quem usa trata o erro de cada uma, na ordem que quiser */
function pedirJuntas(itens, consulta) {
  const vagas = Array(JUNTAS).fill(Promise.resolve());
  return new Map(
    itens.map((item, i) => {
      const resposta = vagas[i % JUNTAS].then(() => consulta(item));
      vagas[i % JUNTAS] = resposta.catch(() => {});
      return [item, resposta];
    }),
  );
}

const pedirModelo = (id, a, b) =>
  pedir(`hourly=${HORARIAS}&models=${id}&start_date=${iso(a)}&end_date=${iso(b)}`, undefined, b - a > 15 ? DEMORADA : CURTA);

/**
 * Guarda o que veio de um modelo, com todas as variáveis e antecedências.
 * @param {object} H a resposta de pedirModelo
 * @param {number} hoje a partir de depois de amanhã, a previsão do mesmo dia é passageira
 * @returns {Promise<number>} quantos valores vieram
 */
async function guardarModelo(id, H, hoje) {
  let n = 0;
  for (let i = 0; i < H.time.length; i++) {
    const hora = H.time[i] / 3600;
    const dia = diaDe(hora);
    const D = abertos.get(dia) || (await abrir(dia));
    for (const api of APIS)
      for (const l of ANTECEDENCIAS) {
        const x = H[nomeNaApi(api, l)]?.[i];
        if (!existe(x)) continue;
        n++;
        if (l === 0 && dia > hoje + 1) guardarFutura(dia, hora, api, id, x);
        else guardar(D, dia, hora, api, id, l, x);
      }
  }
  return n;
}

/** Busca os dias a…b em todos os modelos. Devolve os que responderam. */
export async function coletar(a, b, hoje) {
  const feitos = new Set();
  const respostas = pedirJuntas(
    MODELOS.map(({ id }) => id),
    (id) => pedirModelo(id, a, b),
  );
  for (const [id, resposta] of respostas) {
    try {
      await guardarModelo(id, await resposta, hoje);
      feitos.add(id);
    } catch (e) {
      aviso(`${id}, ${iso(a)} a ${iso(b)}: ${e.message}`);
    }
  }
  if (feitos.size >= BASTANTE) for (let d = a; d <= Math.min(b, hoje + 1); d++) carimbar(await abrir(d), d);
  console.log(`previsões de ${iso(a)} a ${iso(b)}: ${feitos.size} de ${MODELOS.length} modelos`);
  return feitos;
}

/** Até que data, para trás, o histórico de cada modelo já foi buscado. */
const REGISTRO = 'dados/modelos.json';

/** Modelo que acabou de entrar na lista ganha também as previsões antigas que o Open-Meteo tiver dele. */
export async function buscarHistoricoDosNovos(hoje) {
  // sem registro é a primeira execução de todas: a coleta dos dias antigos já traz todos os modelos
  const todos = Object.fromEntries(MODELOS.map(({ id }) => [id, INICIO_PREVISOES]));
  const registro = await lerJson(REGISTRO, todos);
  const inicio = deIso(INICIO_PREVISOES);
  for (const { id } of MODELOS) {
    let b = registro[id] ? deIso(registro[id]) - 1 : hoje - 4;
    while (b >= inicio && !semTempo()) {
      const a = Math.max(inicio, b - DIAS_POR_CONSULTA + 1);
      try {
        const n = await guardarModelo(id, await pedirModelo(id, a, b), hoje);
        console.log(`histórico de ${id}, ${iso(a)} a ${iso(b)}: ${n} valores`);
        b = n ? a - 1 : inicio - 1; // um bloco vazio quer dizer que o arquivo dele começa depois
        registro[id] = iso(b + 1);
      } catch (e) {
        aviso(`histórico de ${id}: ${e.message}`);
        break;
      }
      await gravarDias();
    }
  }
  await gravar(REGISTRO, `${JSON.stringify(registro, null, 1)}\n`);
}

/* ---------- rodadas ---------- */
/** Onde o Open-Meteo publica a hora da rodada, quando o nome não é o do modelo. */
const ARQUIVO_DA_RODADA = {
  [WN3]: 'google_weathernext3_station_ensemble_mean',
  gfs_seamless: 'ncep_gfs013',
  icon_seamless: 'dwd_icon',
  ukmo_seamless: 'ukmo_global_deterministic_10km',
  gem_seamless: 'cmc_gem_gdps_15km',
  meteofrance_seamless: 'meteofrance_arpege_world025',
  jma_seamless: 'jma_gsm',
};

async function rodadaDe(servidor, modelo) {
  try {
    const url = `${servidor}/data/${ARQUIVO_DA_RODADA[modelo] || modelo}/static/meta.json`;
    const { json } = await buscarJson(url, { tentativas: 2, limite: 10e3 });
    return json.last_run_initialisation_time ? json.last_run_initialisation_time / 3600 : null;
  } catch {
    return null;
  }
}

/**
 * Hora da rodada mais recente de cada modelo.
 * O servidor de conjuntos costuma ter o WeatherNext 3 um dia antes do servidor de previsões antigas: vale o mais novo.
 */
export async function rodadas() {
  const horas = {};
  await Promise.all(MODELOS.map(async ({ id }) => (horas[id] = await rodadaDe(ANTIGAS, id))));
  const noConjunto = await rodadaDe(CONJUNTOS, WN3);
  let rotaWN3;
  if (existe(noConjunto) && noConjunto >= (horas[WN3] ?? 0)) {
    horas[WN3] = noConjunto;
    rotaWN3 = `${CONJUNTOS}/v1/ensemble`;
  }
  const escrita = ({ id, nome }) =>
    `${nome} ${existe(horas[id]) ? `${new Date(horas[id] * 36e5).toISOString().slice(5, 13)}Z` : '?'}`;
  console.log(`rodadas: ${MODELOS.map(escrita).join(', ')}`);
  return { horas, rotaWN3 };
}

/**
 * O Open-Meteo não arquiva as rodadas antigas do WeatherNext 3. O robô guarda a atual como previsão de 1 a 7 dias antes:
 * a antecedência N de uma hora é a da última coleta feita pelo menos N×24 horas antes dela.
 * As próximas horas também valem como previsão do mesmo dia, porque esta rodada pode ser mais nova que a da coleta geral.
 */
export async function fotografarWN3(rota, hoje) {
  const inicio = AGORA_H + 1;
  const apis = APIS.filter((api) => !SEM_RAJADA(WN3, api));
  const H = await pedir(`hourly=${apis.join(',')}&models=${WN3}&start_date=${iso(hoje)}&end_date=${iso(hoje + 8)}`, rota);
  let n = 0;
  for (let i = 0; i < H.time.length; i++) {
    const hora = H.time[i] / 3600;
    if (hora < inicio) continue;
    const antecedencia = Math.floor((hora - inicio) / 24);
    const dia = diaDe(hora);
    const D = await abrir(dia);
    for (const api of apis) {
      const x = H[api]?.[i];
      if (!existe(x)) continue;
      if (dia > hoje + 1) guardarFutura(dia, hora, api, WN3, x);
      else guardar(D, dia, hora, api, WN3, 0, x);
      if (antecedencia < 1 || antecedencia > 7) continue;
      guardar(D, dia, hora, api, WN3, antecedencia, x);
      n++;
    }
  }
  console.log(`WeatherNext 3: ${n} valores guardados para os próximos dias`);
}

/**
 * O servidor de previsões antigas demora mais de um dia para trocar a rodada atual do AIFS conjunto, embora diga que já a tem
 * (https://github.com/open-meteo/open-meteo/issues/2474). O de conjuntos está em dia: de hoje em diante vale ele.
 */
export async function atualizarAIFSconjunto(hoje) {
  const H = await pedir(
    `hourly=${APIS.join(',')}&models=${AIFS_CONJUNTO}&start_date=${iso(hoje)}&end_date=${iso(hoje + 8)}`,
    `${CONJUNTOS}/v1/ensemble`,
  );
  let trocados = 0;
  for (let i = 0; i < H.time.length; i++) {
    const hora = H.time[i] / 3600;
    const dia = diaDe(hora);
    const D = await abrir(dia);
    for (const api of APIS) {
      const x = H[api]?.[i];
      if (!existe(x)) continue;
      trocados++;
      if (dia > hoje + 1) guardarFutura(dia, hora, api, AIFS_CONJUNTO, x);
      else guardar(D, dia, hora, api, AIFS_CONJUNTO, 0, x);
    }
  }
  console.log(`AIFS conjunto: ${trocados} valores da rodada atual`);
}

/** Os dias que faltam para a previsão estendida, só da rodada atual. Se um modelo falhar, os outros bastam. */
export async function coletarLonge(hoje, { rotaWN3 }) {
  const [a, b] = [hoje + DIAS + 1, hoje + DIAS_ESTENDIDA];
  const apisDe = (id) => APIS.filter((api) => !SEM_RAJADA(id, api));
  const respostas = pedirJuntas(LONGOS, (id) => {
    const rota = id === WN3 ? rotaWN3 : id === AIFS_CONJUNTO ? `${CONJUNTOS}/v1/ensemble` : undefined;
    return pedir(`hourly=${apisDe(id).join(',')}&models=${id}&start_date=${iso(a)}&end_date=${iso(b)}`, rota);
  });
  for (const [id, resposta] of respostas) {
    const apis = apisDe(id);
    try {
      const H = await resposta;
      H.time.forEach((t, i) => {
        const hora = t / 3600;
        for (const api of apis) if (existe(H[api]?.[i])) guardarFutura(diaDe(hora), hora, api, id, H[api][i], longe);
      });
    } catch (e) {
      aviso(`previsão estendida, ${id}: ${e.message}`);
    }
  }
}

/**
 * O que a rodada atual de cada modelo prevê para hoje e os dias seguintes, até o último da estendida: dias[k][resumo][modelo].
 * Usa o que acabou de ser coletado. Modelo que não respondeu agora ou com rodada velha fica de fora.
 */
export async function proximosDias(hoje, { horas }, responderam) {
  const dias = Array.from({ length: DIAS_ESTENDIDA }, () => Object.fromEntries(Object.keys(RESUMOS).map((nome) => [nome, {}])));
  const serieDe = async (dia, api, modelo) => {
    const futura = (futuras.get(dia) ?? longe.get(dia))?.[api]?.[modelo]?.[0];
    return crivo(api, futura ?? (dia > hoje + DIAS ? [] : ((await abrir(dia)).v[api]?.[modelo]?.[0] ?? []))) || [];
  };
  for (const { id } of MODELOS) {
    if (!responderam.has(id)) continue;
    if (existe(horas[id]) && AGORA_H - horas[id] > RODADA_VELHA) {
      aviso(`${id}: rodada com mais de ${RODADA_VELHA} h, fora da combinada`);
      continue;
    }
    for (let k = 0; k < DIAS_ESTENDIDA; k++)
      for (const [nome, { api, comeca }] of Object.entries(RESUMOS)) {
        const doDia = (await serieDe(hoje + k, api, id)).slice(comeca);
        const doSeguinte = comeca ? (await serieDe(hoje + k + 1, api, id)).slice(0, comeca) : [];
        const valor = resumirDia(nome, [...doDia, ...doSeguinte].filter(existe), k < DIAS ? undefined : HORAS_LONGE);
        if (valor !== null) dias[k][nome][id] = valor;
      }
  }
  return dias;
}
