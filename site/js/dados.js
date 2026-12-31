// Os arquivos que o robô publica: índice, medições e previsões por mês, combinada, previsão e climatologia.
import { ANTECEDENCIAS, COL, FORMATO, INICIO_PREVISOES, N_COLUNAS, VARIAVEIS } from './config.js';
import { existe } from './numeros.js';
import { expandir } from './pacote.js';
import { deIso, diaDe, hoje, inicioDoDia, mesDe, mesesEntre } from './tempo.js';

const tem = (x) => x === x; // NaN é buraco

/* ---------- índice ---------- */
let indice = null;
/** Cresce quando os dados mudam. Quem guarda contas prontas usa isto para saber se ainda valem. */
let edicao = 0;
export const oIndice = () => indice;
export const aEdicao = () => edicao;

/** O navegador e o GitHub guardam cópias da página por uns minutos: sem isto, recarregar podia trazer de volta dados mais velhos. */
const CHAVE_INDICE = 'a735.indice';
const CHAVE_RECENTES = 'a735.recentes';
function lembrado(chave) {
  try {
    return JSON.parse(localStorage.getItem(chave));
  } catch {
    return null;
  }
}
function lembrar(chave, x) {
  try {
    localStorage.setItem(chave, JSON.stringify(x));
  } catch {
    // sem armazenamento, vale só para a visita
  }
}

function usar(novo) {
  indice = novo;
  edicao++;
  lembrar(CHAVE_INDICE, novo);
}
/** Começa pelo índice mais novo que se conhece: o que veio na página ou o último visto neste navegador. */
export function usarEmbutido() {
  let daPagina = null;
  try {
    daPagina = JSON.parse(document.getElementById('indice').textContent);
  } catch {
    // página sem índice embutido: sincronizar() busca o arquivo
  }
  const [maisNovo] = [daPagina, lembrado(CHAVE_INDICE)]
    .filter((x) => x?.formato === FORMATO)
    .sort((a, b) => b.geradoEm - a.geradoEm);
  if (maisNovo) usar(maisNovo);
  return Boolean(indice);
}

/** Saiu código novo com a página aberta. Recarrega no máximo uma vez por minuto, para nunca girar em círculo. */
export function recarregar() {
  const ultima = Number(sessionStorage.getItem('a735.recarga')) || 0;
  if (Date.now() - ultima < 6e4) return;
  sessionStorage.setItem('a735.recarga', String(Date.now()));
  location.reload();
}

/**
 * Confere se o robô publicou algo novo. Devolve se os dados mudaram.
 * @param qualquer aceita também um índice mais velho: quando os arquivos do que está em uso não existem no servidor
 */
export async function sincronizar(qualquer = false) {
  const r = await fetch(`dados/indice.json?t=${Date.now()}`, { cache: 'no-cache' });
  if (!r.ok) throw Error(`O site respondeu ${r.status} ao pedir o índice dos dados.`);
  const novo = await r.json();
  if (novo.formato !== FORMATO) {
    recarregar(); // só o código novo sabe ler estes dados
    return false;
  }
  if (indice && (qualquer ? novo.geradoEm === indice.geradoEm : novo.geradoEm <= indice.geradoEm)) return false;
  usar(novo);
  return true;
}

/* ---------- arquivos ---------- */
/** O nome do arquivo leva a impressão do conteúdo: se sumiu do servidor, o índice em uso ficou velho. */
export class IndiceVelho extends Error {
  constructor() {
    super('Os dados acabaram de mudar no servidor. Tente de novo em um minuto.');
  }
}

const MAX_NA_MEMORIA = 600;
const arquivos = new Map(); // nome → { promessa, valor }

function arquivo(nome, marca) {
  const chave = `${nome}.${marca}`;
  let a = arquivos.get(chave);
  if (a)
    arquivos.delete(chave); // volta para o fim da fila: sai da memória quem está há mais tempo sem uso
  else {
    a = { valor: null };
    a.promessa = (async () => {
      const r = await fetch(`dados/${chave}.json`);
      if (r.status === 404) throw new IndiceVelho();
      if (!r.ok) throw Error(`O site respondeu ${r.status} ao pedir ${nome}.`);
      return (a.valor = await r.json());
    })();
    a.promessa.catch(() => arquivos.delete(chave));
  }
  arquivos.set(chave, a);
  if (arquivos.size > MAX_NA_MEMORIA) arquivos.delete(arquivos.keys().next().value);
  return a;
}
const naMao = (nome, marca) => (marca ? arquivos.get(`${nome}.${marca}`)?.valor : null);

/** Executa uma carga; se o índice estava velho, atualiza e tenta de novo. */
export async function comIndiceNovo(carga) {
  try {
    return await carga();
  } catch (e) {
    if (!(e instanceof IndiceVelho) || !(await sincronizar(true))) throw e;
    return carga();
  }
}

const carregarUm = (nome) => comIndiceNovo(() => (indice.arquivos[nome] ? arquivo(nome, indice.arquivos[nome]).promessa : null));
export const carregarPrevisao = () => carregarUm('previsao');
export const carregarClimatologia = () => carregarUm('estacao');
export const carregarCombinada = () => carregarUm('combinada');
export const carregarAlertas = () => carregarUm('alertas');
/** null enquanto o robô não a publicar */
export const carregarLonga = async () => (indice.arquivos.longa ? carregarUm('longa') : null);

export const carregarMedicoes = (a, b) =>
  Promise.all(
    mesesEntre(a, b).map((mes) => indice.arquivos.obs[mes] && arquivo(`obs/${mes}`, indice.arquivos.obs[mes]).promessa),
  );

const nomeDoMes = (api, mes, antes) => `${api}/${mes}-${antes}`;
export const carregarPrevisoes = (api, a, b, antes) =>
  Promise.all(
    mesesEntre(a, b).map((mes) => {
      const marca = indice.arquivos[api]?.[mes];
      return marca && arquivo(nomeDoMes(api, mes, antes), marca).promessa;
    }),
  );

/* ---------- leituras importadas neste navegador ---------- */
const CHAVE_MINHAS = 'a735.minhas';
let minhas = new Map(); // hora → 11 medidas
export const temMinhas = () => minhas.size > 0;

export function lerMinhas() {
  try {
    minhas = new Map(JSON.parse(localStorage.getItem(CHAVE_MINHAS) || '[]'));
  } catch {
    minhas = new Map();
  }
}
function guardarMinhas() {
  edicao++;
  if (minhas.size) localStorage.setItem(CHAVE_MINHAS, JSON.stringify([...minhas]));
  else localStorage.removeItem(CHAVE_MINHAS);
}
export function esquecerMinhas() {
  minhas.clear();
  guardarMinhas();
}

/** O que o robô publicou para uma hora, ou null. */
function publicada(hora) {
  const mes = mesDe(diaDe(hora));
  const M = naMao(`obs/${mes}`, indice.arquivos.obs[mes]);
  if (!M?.medido) return null;
  const r = Array.from({ length: N_COLUNAS }, (_, c) => coluna(M, 'medido', c)[hora - M.t0]);
  return r.some(existe) ? r : null;
}

/**
 * Junta leituras importadas. Só guarda o que o robô ainda não tem: a medição oficial vale mais.
 * @returns {Promise<number>} quantas horas trouxeram algo novo
 */
export async function importar(leituras) {
  const horas = leituras.map(([h]) => h);
  const [a, b] = horas.reduce(([x, y], h) => [Math.min(x, h), Math.max(y, h)], [Infinity, -Infinity]);
  await comIndiceNovo(() => carregarMedicoes(diaDe(a), diaDe(b)));
  let novas = 0;
  for (const [hora, valores] of leituras) {
    const oficial = publicada(hora);
    const falta = valores.map((x, c) => (oficial && existe(oficial[c]) ? null : x));
    if (falta.every((x) => x === null)) continue;
    const antes = minhas.get(hora);
    minhas.set(
      hora,
      falta.map((x, c) => x ?? antes?.[c] ?? null),
    );
    novas++;
  }
  guardarMinhas();
  return novas;
}

/** Depois que o robô passa a ter as horas importadas, a cópia deste navegador perde a função. */
export function descartarRepetidas() {
  let mudou = false;
  for (const [hora, valores] of minhas) {
    const oficial = publicada(hora);
    if (!oficial || valores.some((x, c) => x !== null && !existe(oficial[c]))) continue;
    minhas.delete(hora);
    mudou = true;
  }
  if (mudou) guardarMinhas();
}

/* ---------- leituras transmitidas depois da última coleta do robô ---------- */
const recentes = new Map(); // hora → 11 medidas
export function receberLeituras(leituras) {
  for (const [hora, valores] of leituras) recentes.set(hora, valores);
  if (!leituras.length) return;
  edicao++;
  lembrar(
    CHAVE_RECENTES,
    [...recentes].filter(([hora]) => hora > indice.obsAte),
  );
}
/** As que este navegador já tinha buscado: ao recarregar, a página não volta para a hora da última coleta do robô. */
export function lerRecentes() {
  const velha = Date.now() / 36e5 - 48;
  for (const [hora, valores] of lembrado(CHAVE_RECENTES) || [])
    if (hora > velha && hora > indice.obsAte) recentes.set(hora, valores);
}

export const leiturasRecentes = () => [...recentes];

/* ---------- medições ---------- */
/** Primeira e última hora com medição, contando as que só este navegador tem. */
export function pontas() {
  let a = indice?.obsDe ?? Infinity;
  let b = indice?.obsAte ?? -Infinity;
  for (const h of [...recentes.keys(), ...minhas.keys()]) {
    if (h < a) a = h;
    if (h > b) b = h;
  }
  return [a, b];
}

/** Desfaz a compactação de uma coluna do mês, uma vez só. */
function coluna(M, fonte, c) {
  M.prontas ??= {};
  return (M.prontas[fonte + c] ??= expandir(M[fonte][c].v, M[fonte][c].e));
}

/**
 * Valores medidos de uma variável, hora a hora, já na unidade da previsão. A estação vem primeiro, depois o que
 * só este navegador tem (leituras recém-transmitidas e importadas) e, se pedido, o ERA5 ajustado.
 * @returns {{valores: Float64Array, doEra: Uint8Array}} NaN onde não há nada
 */
export function medido(v, h0, n, comEra) {
  const c = VARIAVEIS[v];
  const fator = c.fator || 1;
  const valores = new Float64Array(n).fill(NaN);
  const doEra = new Uint8Array(n);
  // sem a máxima ou a mínima da hora, serve a temperatura no fim dela
  const colunas = c.dia && (c.coluna === COL.tempMax || c.coluna === COL.tempMin) ? [c.coluna, COL.temp] : [c.coluna];
  const meses = mesesEntre(diaDe(h0), diaDe(h0 + n - 1))
    .map((mes) => naMao(`obs/${mes}`, indice.arquivos.obs[mes]))
    .filter(Boolean);
  const preencher = (fonte, marca) => {
    for (const M of meses) {
      if (!M[fonte]) continue;
      const desvio = M.t0 - h0;
      for (const k of colunas) {
        const serie = coluna(M, fonte, k);
        const fim = Math.min(serie.length, n - desvio);
        for (let i = Math.max(0, -desvio); i < fim; i++) {
          const j = i + desvio;
          if (tem(valores[j]) || !tem(serie[i])) continue;
          valores[j] = serie[i] * fator;
          doEra[j] = marca;
        }
      }
    }
  };
  preencher('medido', 0);
  for (const [hora, r] of [...recentes, ...minhas]) {
    const j = hora - h0;
    const x = colunas.map((k) => r[k]).find(existe);
    if (j >= 0 && j < n && !tem(valores[j]) && x !== undefined) valores[j] = x * fator;
  }
  if (comEra) preencher('era5', 1);
  return { valores, doEra };
}

function resumir(modo, a, b) {
  if (modo === 'max') return Math.max(a, b);
  return modo === 'min' ? Math.min(a, b) : a + b;
}

/** Junta horas em dias. Dia com menos horas que o mínimo fica vazio. */
function emDias(horas, dias, modo, minimo, saida = new Float64Array(dias).fill(NaN)) {
  for (let d = 0; d < dias; d++) {
    let valor = NaN;
    let n = 0;
    for (let i = d * 24; i < d * 24 + 24; i++) {
      if (!tem(horas[i])) continue;
      valor = n ? resumir(modo, valor, horas[i]) : horas[i];
      n++;
    }
    if (n >= minimo) saida[d] = valor;
  }
  return saida;
}

const HORAS_MEDIDAS = 20;
const HORAS_PREVISTAS = 22;

/** Valores medidos por dia. O INMET marca a hora que terminou: o dia vai da 1h à meia-noite. */
export function medidoPorDia(v, d0, dias, comEra) {
  const h = medido(v, inicioDoDia(d0) + 1, dias * 24, comEra);
  const valores = emDias(h.valores, dias, VARIAVEIS[v].dia, HORAS_MEDIDAS);
  // com 20 horas medidas o dia de hoje ainda não acabou: a mínima pode vir às 23h
  const agora = hoje() - d0;
  if (agora >= 0 && agora < dias && !tem(h.valores[agora * 24 + 23])) valores[agora] = NaN;
  const doEra = new Uint8Array(dias);
  for (let d = 0; d < dias; d++) {
    let daEstacao = 0;
    for (let i = d * 24; i < d * 24 + 24; i++) if (tem(h.valores[i]) && !h.doEra[i]) daEstacao++;
    doEra[d] = daEstacao < HORAS_MEDIDAS ? 1 : 0;
  }
  return { valores, doEra };
}

/* ---------- previsões ---------- */
/** Buscadas agora, direto do Open-Meteo: valem mais que as do robô. "variável|modelo|antecedência" → { h0, valores } */
const aoVivo = new Map();
export function receberAoVivo(api, modelo, antes, h0, valores) {
  aoVivo.set(`${api}|${modelo}|${antes}`, { h0, valores });
  edicao++;
}
export const esquecerAoVivo = () => aoVivo.clear();

/** Previsão hora a hora de um modelo, ou null se ele não tem nada no período. */
function previstoPorHora(api, modelo, antes, h0, n) {
  const saida = new Float64Array(n).fill(NaN);
  let algum = false;
  for (const mes of mesesEntre(diaDe(h0), diaDe(h0 + n - 1))) {
    const M = naMao(nomeDoMes(api, mes, antes), indice.arquivos[api]?.[mes]);
    const serie = M?.d[modelo];
    if (!serie) continue;
    let atual = 0;
    for (let i = 0, j = M.t0 - h0; i < serie.length && j < n; i++, j++) {
      if (serie[i] === null) continue;
      atual += serie[i];
      if (j < 0) continue;
      saida[j] = atual / M.escala;
      algum = true;
    }
  }
  const vivo = aoVivo.get(`${api}|${modelo}|${antes}`);
  vivo?.valores.forEach((x, i) => {
    const j = vivo.h0 + i - h0;
    if (j < 0 || j >= n || !existe(x)) return;
    saida[j] = x;
    algum = true;
  });
  return algum ? saida : null;
}

/** Previsão de uma variável: por hora a partir da hora inicial do dia d0, ou por dia. */
export function previsto(v, modelo, antes, d0, dias) {
  const c = VARIAVEIS[v];
  if (!c.dia) return previstoPorHora(c.api, modelo, antes, inicioDoDia(d0), dias * 24);
  // a chuva de cada hora é a da hora que terminou; a temperatura e o vento são do instante
  const desvio = c.dia === 'soma' ? 1 : 0;
  const horas = previstoPorHora(c.api, modelo, antes, inicioDoDia(d0) + desvio, dias * 24);
  return horas && emDias(horas, dias, c.dia, HORAS_PREVISTAS);
}

/** A combinada do site para a máxima ou a mínima, dia a dia. */
export function combinadaPorDia(qual, antes, d0, dias) {
  const C = naMao('combinada', indice.arquivos.combinada);
  if (!C) return null;
  const serie = expandir(C.serie[qual][antes], C.escala);
  const saida = Float64Array.from({ length: dias }, (_, i) => serie[d0 + i - C.d0] ?? NaN);
  // "1 dia antes" de quinta só existe na quarta: até lá vale a previsão de agora, como nos modelos do Open-Meteo
  const primeiro = C.proximos[0]?.[0];
  for (const [dia, max, min] of C.proximos) {
    const i = dia - d0;
    const x = qual === 'max' ? max : min;
    if (dia >= primeiro + antes && i >= 0 && i < dias && !tem(saida[i]) && existe(x)) saida[i] = x;
  }
  return saida;
}

export const primeiroDiaComPrevisao = () => deIso(INICIO_PREVISOES);

/* ---------- limpeza ---------- */
/** Tira do armazenamento do aparelho os arquivos que o índice não usa mais. */
export async function limparCaixa(pastaDoCodigo) {
  if (!('caches' in window) || !indice) return;
  const validos = new Set();
  const incluir = (nome, marca) => validos.add(`${nome}.${marca}.json`);
  for (const [nome, x] of Object.entries(indice.arquivos)) {
    if (typeof x === 'string') incluir(nome, x);
    else
      for (const [mes, marca] of Object.entries(x)) {
        if (nome === 'obs') incluir(`obs/${mes}`, marca);
        else for (const l of ANTECEDENCIAS) incluir(nomeDoMes(nome, mes, l), marca);
      }
  }
  const caixa = await caches.open('a735');
  for (const pedido of await caixa.keys()) {
    const { pathname } = new URL(pedido.url);
    const [, dado] = pathname.split('/dados/');
    const codigo = /\/a\/[0-9a-f]{8}\//.test(pathname);
    if ((dado && dado !== 'indice.json' && !validos.has(dado)) || (codigo && !pathname.startsWith(pastaDoCodigo)))
      await caixa.delete(pedido);
  }
}
