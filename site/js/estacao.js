// Leituras da A735 que o INMET transmite de hora em hora na rede mundial da OMM (WIS2). O Met Office e a NOAA guardam uma cópia
// aberta na nuvem da Amazon por um ou dois dias: https://registry.opendata.aws/wis2-global-cache/
// São os mesmos valores da tabela do site do INMET, menos a radiação, que a mensagem leva sempre zerada.
import { lerBufr } from './bufr.js';
import { COL, N_COLUNAS } from './config.js';
import { existe } from './numeros.js';

const NUVEM = 'https://wis2globalcache.s3.us-east-1.amazonaws.com';
/** Número da estação na OMM. */
const BLOCO = 86;
const NUMERO = 839;
const PREFIXO = `data/br-inmet/data/core/weather/surface-based-observations/synop/WIGOS_0-20000-0-${BLOCO}${NUMERO}_`;
const JUNTAS = 6; // mensagens pedidas ao mesmo tempo
const LIMITE = 30e3;

const celsius = (kelvin) => kelvin - 273.15;
const PERIODO = 4025; // em minutos, vale para os valores que vêm depois dele
const HORA = -60;
/** Elemento → coluna. O mesmo elemento se repete na mensagem com outro sentido: vale a primeira vez, no período certo. */
// prettier-ignore
const MEDIDAS = {
  12101: { coluna: COL.temp, converter: celsius },
  12111: { coluna: COL.tempMax, converter: celsius, periodo: HORA },
  12112: { coluna: COL.tempMin, converter: celsius, periodo: HORA },
  13003: { coluna: COL.umidade },
  12103: { coluna: COL.orvalho, converter: celsius },
  10004: { coluna: COL.pressao, converter: (pascal) => pascal / 100 },
  11002: { coluna: COL.vento },
  11001: { coluna: COL.direcao },
  11041: { coluna: COL.rajada, periodo: HORA },
  13011: { coluna: COL.chuva, periodo: HORA, converter: (mm) => Math.max(0, mm) }, // −0,1 é chuva que nem deu para medir
};

/** Uma mensagem em leitura: [hora em UTC, 11 medidas na ordem de COL]. */
export function leituraDaMensagem(bytes) {
  const primeiro = {};
  const valores = Array(N_COLUNAS).fill(null);
  const vistas = new Set();
  let periodo = null;
  for (const [descritor, x] of lerBufr(bytes)) {
    primeiro[descritor] ??= x;
    if (descritor === PERIODO) periodo = x;
    const m = MEDIDAS[descritor];
    if (!m || vistas.has(m.coluna) || (m.periodo && m.periodo !== periodo)) continue;
    vistas.add(m.coluna);
    if (x !== null) valores[m.coluna] = +(m.converter ? m.converter(x) : x).toFixed(1);
  }
  if (primeiro[1001] !== BLOCO || primeiro[1002] !== NUMERO) throw Error('leitura de outra estação');
  const [ano, mes, dia, hora] = [4001, 4002, 4003, 4004].map((d) => primeiro[d]);
  return [Date.UTC(ano, mes - 1, dia, hora) / 36e5, valores];
}

async function pedir(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(LIMITE) });
  if (!r.ok) throw Error(`a cópia da rede da OMM respondeu ${r.status}`);
  return r;
}

/** Arquivos disponíveis por hora. Quando o INMET transmite a mesma hora de novo, vale o último envio. */
function arquivosPorHora(lista) {
  const porHora = new Map();
  const entrada = /<Key>([^<]*_(\d{4})(\d\d)(\d\d)T(\d\d)0000[^<]*)<\/Key>\s*<LastModified>([^<]+)</g;
  for (const [, nome, ano, mes, dia, h, envio] of lista.matchAll(entrada)) {
    const hora = Date.UTC(ano, mes - 1, dia, h) / 36e5;
    if (!(porHora.get(hora)?.envio > envio)) porHora.set(hora, { nome, envio });
  }
  return porHora;
}

/**
 * Busca as leituras das últimas 24 a 48 horas.
 * @param {(hora: number) => boolean} interessa quais horas baixar
 * @returns {Promise<{leituras: [number, (number|null)[]][], falhas: number}>} em ordem de hora
 */
export async function leiturasTransmitidas(interessa = () => true, nuvem = NUVEM) {
  const lista = await (await pedir(`${nuvem}/?list-type=2&prefix=${encodeURIComponent(PREFIXO)}`)).text();
  const fila = [...arquivosPorHora(lista)].filter(([hora]) => interessa(hora));
  const leituras = [];
  let falhas = 0;
  const operario = async () => {
    while (fila.length) {
      const [, { nome }] = fila.pop();
      try {
        const leitura = leituraDaMensagem(new Uint8Array(await (await pedir(`${nuvem}/${nome}`)).arrayBuffer()));
        if (leitura[1].some(existe)) leituras.push(leitura);
      } catch {
        falhas++;
      }
    }
  };
  await Promise.all(Array.from({ length: JUNTAS }, operario));
  return { leituras: leituras.sort((a, b) => a[0] - b[0]), falhas };
}
