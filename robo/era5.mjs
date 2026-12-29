// Reanálise ERA5 do Open-Meteo no ponto da A735: fica guardada como veio em dados/era5/<ano>.json
// e, ajustada à estação, completa as horas que ela não mediu.
import { mkdir, writeFile } from 'node:fs/promises';
import { COL, ESTACAO, N_COLUNAS } from '../site/js/config.js';
import { FUSO, diaDe, iso, mesDe, primeiroDia } from '../site/js/tempo.js';
import { AGORA, aviso, buscarJson, lerJson, semTempo } from './util.mjs';

// prettier-ignore
export const COLUNAS = [
  'temperature_2m', 'dew_point_2m', 'relative_humidity_2m', 'surface_pressure', 'wind_speed_10m',
  'wind_direction_10m', 'wind_gusts_10m', 'shortwave_radiation', 'precipitation',
];
const PASTA = 'dados/era5';
const FONTE = process.env.ERA_BASE || 'https://archive-api.open-meteo.com';
/** O ERA5 sai uns 5 dias depois. */
const ATRASO = 5;
const CONFERIR_A_CADA = 20 * 36e5;
const data = (ms) => new Date(ms).toISOString().slice(0, 10);

const pedir = async (parametros, valido) => {
  const ponto = `latitude=${ESTACAO.lat}&longitude=${ESTACAO.lon}&elevation=${ESTACAO.alt}&models=era5_seamless`;
  return (await buscarJson(`${FONTE}/v1/archive?${ponto}&${parametros}`, { limite: 180e3, valido })).json;
};

/** Completa os arquivos: ano fechado uma vez só; no ano corrente (e no anterior, em janeiro), só o que falta. */
export async function atualizarEra() {
  await mkdir(PASTA, { recursive: true });
  const hoje = Math.floor(AGORA / 864e5);
  const anos = [];
  for (let ano = ESTACAO.fundacao; ano <= new Date(AGORA).getUTCFullYear(); ano++) {
    const caminho = `${PASTA}/${ano}.json`;
    const t0 = Date.UTC(ano, 0, 1) / 36e5;
    const fim = Date.UTC(ano + 1, 0, 1) / 36e5;
    const A = await lerJson(caminho, { t0, visto: 0, ate: t0 - 1, v: COLUNAS.map(() => []) });
    anos.push(A);
    const temNovidade = A.ate < fim - 1 && (hoje - ATRASO) * 24 + 23 > A.ate && AGORA - A.visto > CONFERIR_A_CADA;
    if (!temNovidade || semTempo()) continue;
    try {
      // volta 3 dias porque as últimas horas costumam ser revistas
      const a = Math.max(t0, A.ate - 72);
      const b = Math.min(fim - 1, hoje * 24 - 1);
      const periodo = `start_date=${data(a * 36e5)}&end_date=${data(b * 36e5)}`;
      const { hourly: H } = await pedir(`${periodo}&hourly=${COLUNAS.join(',')}&timeformat=unixtime`, (j) => j?.hourly);
      COLUNAS.forEach((nome, k) =>
        H[nome].forEach((x, i) => {
          if (x != null) A.v[k][H.time[i] / 3600 - t0] = x;
        }),
      );
      const n = A.v[0].length;
      A.v = A.v.map((v) => Array.from({ length: n }, (_, i) => v[i] ?? null));
      A.ate = t0 - 1 + n;
      A.visto = AGORA;
      const series = A.v.map((v) => JSON.stringify(v)).join(',\n');
      await writeFile(caminho, `{"t0":${A.t0},"visto":${A.visto},"ate":${A.ate},"v":[\n${series}\n]}\n`);
      console.log(`ERA5 ${ano}: até ${data(A.ate * 36e5)}`);
    } catch (e) {
      aviso(`ERA5 ${ano}: ${e.message}`);
    }
  }
  return anos;
}

/** Normal de 1991 a 2020 no ponto da estação: por mês, [máxima média, mínima média, chuva]. Busca uma vez e guarda. */
export async function normalEra() {
  const caminho = `${PASTA}/normal-1991-2020.json`;
  const guardada = await lerJson(caminho, null);
  if (guardada || process.env.SEM_NORMAL) return guardada;
  try {
    const { daily: D } = await pedir(
      'start_date=1991-01-01&end_date=2020-12-31&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=America%2FSao_Paulo',
      (j) => j?.daily,
    );
    const meses = Array.from({ length: 12 }, () => ({ max: 0, min: 0, dias: 0, chuva: 0 }));
    D.time.forEach((dia, i) => {
      const m = meses[+dia.slice(5, 7) - 1];
      if (D.temperature_2m_max[i] == null || D.temperature_2m_min[i] == null) return;
      m.max += D.temperature_2m_max[i];
      m.min += D.temperature_2m_min[i];
      m.chuva += D.precipitation_sum[i] ?? 0;
      m.dias++;
    });
    const normal = meses.map((m) => [m.max / m.dias, m.min / m.dias, m.chuva / 30].map((x) => +x.toFixed(2)));
    await writeFile(caminho, `${JSON.stringify(normal)}\n`);
    return normal;
  } catch (e) {
    aviso(`normal do ERA5: ${e.message}`);
    return null;
  }
}

/* ---------- ajuste à estação ---------- */

/** NaN marca buraco: é o único valor diferente dele mesmo. */
const tem = (x) => x === x;

/** De onde sai cada medida da estação no ERA5: [coluna da estação, coluna do ERA5, fator de unidade, modo]. */
const DIFERENCA = 'diferença'; // soma o desvio médio
const RAZAO = 'razão'; // multiplica pela razão média: vento, rajada e radiação não podem ficar negativos
const CRU = 'cru'; // a chuva entra como está
// prettier-ignore
const ORIGEM = [
  [COL.temp, 0, 1, DIFERENCA], [COL.tempMax, 0, 1, DIFERENCA], [COL.tempMin, 0, 1, DIFERENCA],
  [COL.umidade, 2, 1, DIFERENCA], [COL.orvalho, 1, 1, DIFERENCA], [COL.pressao, 3, 1, DIFERENCA],
  [COL.vento, 4, 1 / 3.6, RAZAO], [COL.rajada, 6, 1 / 3.6, RAZAO], [COL.radiacao, 7, 3.6, RAZAO], [COL.chuva, 8, 1, CRU],
];
const PISO = [-6, -6, -6, 4, -25, 900, 0, 0, 0, 0, 0];
const TETO = [46, 46, 46, 100, 32, 1000, 60, 360, 70, 5000, 150];
const MINIMO_DE_DIAS = 15;

/** Pluviômetro entupido continua transmitindo, só que zero. Dias seguidos com quase nada nele e muita água no ERA5: travou. */
const TRAVADO = { porDia: 1, noEra: 100 };
/** Meio entupido, ele ainda marca um pouco: vale o mês em que mediu menos de metade do vizinho mais seco. Só com 30 mm na região. */
const ENTUPIDO = { parte: 0.5, naRegiao: 30, postos: 3, dias: 25, vao: 2 };

/**
 * Meses em que a estação mediu chuva de menos perto dos pluviômetros vizinhos. Mês seco entre dois assim também conta.
 * @param vizinhos { 'AAAA-MM': [média, quantos postos, o mais seco] }
 * @returns {Array<[number, number]>} períodos, em dias
 */
function mesesEntupidos(naEstacao, vizinhos) {
  const meses = new Map();
  for (const [dia, mm] of naEstacao) {
    const M = meses.get(mesDe(dia)) || { mm: 0, dias: 0, fim: dia };
    meses.set(mesDe(dia), { mm: M.mm + mm, dias: M.dias + 1, fim: Math.max(M.fim, dia) });
  }
  const ordem = [...meses.keys()].sort();
  const ruins = ordem.flatMap((mes, i) => {
    const [media, postos, menor] = vizinhos[mes] || [];
    const { mm, dias } = meses.get(mes);
    const entupido =
      postos >= ENTUPIDO.postos && dias >= ENTUPIDO.dias && media >= ENTUPIDO.naRegiao && mm < ENTUPIDO.parte * menor;
    return entupido ? i : [];
  });
  const juntos = [];
  for (const i of ruins) {
    if (juntos.length && i - juntos.at(-1)[1] <= ENTUPIDO.vao + 1) juntos.at(-1)[1] = i;
    else juntos.push([i, i]);
  }
  return juntos.map(([a, b]) => [primeiroDia(ordem[a]), meses.get(ordem[b]).fim]);
}

/**
 * Apaga a chuva dos períodos em que o pluviômetro travou, para o ERA5 entrar no lugar. As medições guardadas não mudam.
 * @param vizinhos chuva de cada mês nos pluviômetros vizinhos
 * @returns {{lista: Array, periodos: Array<[number, number]>}} medições sem essas chuvas, e os períodos, em dias
 */
export function semPluviometroTravado(lista, eras, vizinhos = {}) {
  const naEstacao = new Map();
  for (const [hora, r] of lista)
    if (r[COL.chuva] != null) naEstacao.set(diaDe(hora - 1), (naEstacao.get(diaDe(hora - 1)) || 0) + r[COL.chuva]);
  const noEra = new Map();
  for (const { t0, v } of eras)
    v[COLUNAS.indexOf('precipitation')].forEach((x, i) => {
      if (x) noEra.set(diaDe(t0 + i - 1), (noEra.get(diaDe(t0 + i - 1)) || 0) + x);
    });

  const periodos = mesesEntupidos(naEstacao, vizinhos);
  let atual = null;
  const fechar = () => {
    if (atual?.era >= TRAVADO.noEra) periodos.push([atual.de, atual.ate]);
    atual = null;
  };
  for (const [dia, mm] of naEstacao) {
    if (mm > TRAVADO.porDia) {
      fechar();
      continue;
    }
    atual ??= { de: dia, era: 0 };
    atual.ate = dia;
    atual.era += noEra.get(dia) || 0;
  }
  fechar();
  if (!periodos.length) return { lista, periodos };
  console.log(`pluviômetro travado: ${periodos.map((p) => p.map(iso).join(' a ')).join(', ')}`);
  const travado = (dia) => periodos.some(([de, ate]) => dia >= de && dia <= ate);
  return { lista: lista.map(([hora, r]) => [hora, travado(diaDe(hora - 1)) ? r.with(COL.chuva, null) : r]), periodos };
}

/** Desvio médio entre a estação e o ERA5 nos dias vizinhos que têm os dois. */
function desvioMedio(estacao, era, vizinhos) {
  let soma = 0;
  let peso = 0;
  for (const [j, w] of vizinhos)
    if (tem(estacao[j]) && tem(era[j])) {
      soma += w * (estacao[j] - era[j]);
      peso += w;
    }
  return peso > 0 ? soma / peso : null;
}

/** Junta as horas de cada dia (da 1h à meia-noite, como na estação). Com menos de 20 horas o dia fica vazio. */
function porDia(serie, nd, f, reserva) {
  const saida = new Float32Array(nd).fill(NaN);
  for (let d = 0; d < nd; d++) {
    let valor = NaN;
    let n = 0;
    for (let i = d * 24 + 1; i <= d * 24 + 24; i++) {
      const x = tem(serie[i]) || !reserva ? serie[i] : reserva[i];
      if (!tem(x)) continue;
      valor = n ? f(valor, x) : x;
      n++;
    }
    if (n >= 20) saida[d] = valor;
  }
  return saida;
}

/**
 * Completa os buracos da estação com o ERA5 ajustado a ela. O ajuste é o desvio médio entre os dois na mesma hora do dia,
 * nos dias que têm ambos. Pesa mais quem está na mesma época do ano (desvio de 20 dias) e nos anos próximos.
 * @param lista medições em ordem: [[hora, [11 medidas]], …]
 * @param eras o que atualizarEra devolve
 * @param desdeDia a partir de quando interessam as horas (o começo das previsões)
 */
export function completar(lista, eras, desdeDia) {
  const anos = eras.filter((a) => a.v[0].length);
  if (!anos.length || !lista.length) return null;
  const d0 = Math.ceil((anos[0].t0 + FUSO) / 24);
  const nd = Math.floor((anos.at(-1).ate + 1 + FUSO) / 24) - d0;
  const base = d0 * 24 - FUSO; // hora do primeiro valor das tabelas abaixo
  const tabela = () => new Float32Array(nd * 24 + 24).fill(NaN);

  const E = COLUNAS.map(tabela);
  for (const a of anos)
    a.v.forEach((v, k) =>
      v.forEach((x, i) => {
        const j = a.t0 + i - base;
        if (x != null && j >= 0 && j < E[k].length) E[k][j] = x;
      }),
    );
  const S = Array.from({ length: N_COLUNAS }, tabela);
  for (const [hora, r] of lista) {
    const j = hora - base;
    if (j >= 0 && j < S[0].length) for (let c = 0; c < N_COLUNAS; c++) if (r[c] != null) S[c][j] = r[c];
  }

  const primeiroMedido = Math.max(0, Math.floor((lista[0][0] - base) / 24) + 1);
  /** Dias de treino e pesos: até 60 dias em volta da mesma data, 6 anos para cada lado. Com "ate", só dias anteriores a ele. */
  const vizinhos = (d, ate = Infinity) => {
    const saida = [];
    for (let ano = -6; ano <= 6; ano++) {
      const centro = Math.round(d + ano * 365.25);
      for (let j = Math.max(primeiroMedido, centro - 60); j <= Math.min(nd - 1, centro + 60, ate); j++) {
        saida.push([j, Math.exp(-0.5 * ((j - d - ano * 365.25) / 20) ** 2 - Math.abs(ano) / 1.5)]);
      }
    }
    return saida;
  };

  /** Valor do ERA5 ajustado para a coluna c na hora i do dia d. */
  const ajustar = ([c, e, fator, modo], d, i, viz) => {
    const x = E[e][d * 24 + i] * fator;
    if (modo === CRU) return x;
    let a = 0;
    let b = 0;
    let n = 0;
    for (const [j, w] of viz) {
      const s = S[c][j * 24 + i];
      const y = E[e][j * 24 + i] * fator;
      if (!tem(s) || !tem(y)) continue;
      a += w * (modo === RAZAO ? s : s - y);
      b += modo === RAZAO ? w * y : w;
      n++;
    }
    if (n < MINIMO_DE_DIAS || !(b > 0)) return null;
    return modo === RAZAO ? (x * a) / b : x + a / b;
  };

  // hora a hora, para comparar com as previsões
  const horas = [];
  for (let d = Math.max(primeiroMedido, desdeDia - d0); d < nd; d++) {
    let viz = null;
    const leituras = Array.from({ length: 24 }, () => Array(N_COLUNAS).fill(null));
    for (const origem of ORIGEM) {
      const [c, e] = origem;
      for (let i = 0; i < 24; i++) {
        const j = d * 24 + i;
        const era = E[e][j];
        if (tem(S[c][j]) || !tem(era) || (c === COL.radiacao && era <= 0)) continue;
        viz ??= vizinhos(d);
        const x = ajustar(origem, d, i, viz);
        if (x !== null) leituras[i][c] = +Math.min(TETO[c], Math.max(PISO[c], x)).toFixed(1);
      }
    }
    leituras.forEach((r, i) => {
      if (r.every((x) => x === null)) return;
      const j = d * 24 + i;
      // a tabela é de 32 bits: sem arredondar, 26,1 voltaria como 26,10000038
      const temp = r[COL.temp] ?? (tem(S[COL.temp][j]) ? +S[COL.temp][j].toFixed(1) : null);
      if (temp !== null) {
        if (r[COL.tempMax] !== null) r[COL.tempMax] = Math.max(r[COL.tempMax], temp);
        if (r[COL.tempMin] !== null) r[COL.tempMin] = Math.min(r[COL.tempMin], temp);
        if (r[COL.orvalho] !== null) r[COL.orvalho] = Math.min(r[COL.orvalho], temp);
      }
      horas.push([base + j, r]);
    });
  }

  // máxima, mínima e chuva dos dias incompletos, para a climatologia
  const soma = (a, b) => a + b;
  const era = { max: porDia(E[0], nd, Math.max), min: porDia(E[0], nd, Math.min), chuva: porDia(E[8], nd, soma) };
  const est = {
    max: porDia(S[COL.tempMax], nd, Math.max, S[COL.temp]),
    min: porDia(S[COL.tempMin], nd, Math.min, S[COL.temp]),
    chuva: porDia(S[COL.chuva], nd, soma),
  };
  const dias = new Map();
  for (let d = primeiroMedido; d < nd; d++) {
    if (tem(est.max[d]) && tem(est.chuva[d])) continue;
    const dia = [null, null, null];
    if (!tem(est.max[d])) {
      const viz = vizinhos(d);
      ['max', 'min'].forEach((v, k) => {
        const desvio = desvioMedio(est[v], era[v], viz);
        if (desvio !== null && tem(era[v][d])) dia[k] = era[v][d] + desvio;
      });
    }
    if (!tem(est.chuva[d]) && tem(era.chuva[d])) dia[2] = era.chuva[d];
    if (dia.some((x) => x !== null)) dias.set(d + d0, dia);
  }

  // régua diária da previsão combinada: ERA5 ajustado só com medições de mais de uma semana antes, como na vida real
  const p0 = Math.max(primeiroMedido, desdeDia - d0);
  const regua = { max: Array(nd - p0).fill(NaN), min: Array(nd - p0).fill(NaN) };
  for (let d = p0; d < nd; d++) {
    const viz = vizinhos(d, d - 9);
    for (const v of ['max', 'min']) {
      const desvio = desvioMedio(est[v], era[v], viz);
      if (desvio !== null && tem(era[v][d])) regua[v][d - p0] = era[v][d] + desvio;
    }
  }
  return { horas, dias, ate: anos.at(-1).ate, diario: { d0: p0 + d0, era: { ...regua, chuva: era.chuva.slice(p0) } } };
}
