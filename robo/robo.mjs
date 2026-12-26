// Robô do site A735. Roda no GitHub Actions, sem dependências.
// 1. lê os CSVs da pasta inmet/ e junta em dados/obs.json
// 2. busca no Open-Meteo as previsões arquivadas e grava uma por dia em dados/dias/
// 3. guarda a rodada atual do WeatherNext 3 como previsão de 1 a 7 dias antes
// 4. monta a pasta _site/, que vai para o GitHub Pages
import { readFile, writeFile, mkdir, readdir, copyFile, rm } from 'node:fs/promises';

const EST = { lat: -21.0857, lon: -49.9204, alt: 408 }, FUSO = -3;
const WN3 = 'google_weathernext3_ensemble_mean';
const MODELOS = [WN3, 'ecmwf_ifs', 'ecmwf_aifs025_single', 'gfs_seamless', 'ncep_aigfs025', 'icon_seamless',
  'ukmo_seamless', 'gem_seamless', 'meteofrance_seamless', 'jma_seamless', 'cma_grapes_global'];
const VARS = ['temperature_2m', 'dew_point_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_gusts_10m',
  'surface_pressure', 'precipitation', 'shortwave_radiation'];
const LEADS = [0, 1, 2, 3, 4, 5, 6, 7];
const MAX_DIAS_ATRASADOS = 60; // por execução; o resto fica para a próxima
const BASE = process.env.OM_BASE || 'https://previous-runs-api.open-meteo.com';
const AGORA = process.env.AGORA ? Date.parse(process.env.AGORA) : Date.now();

const ok = x => x != null && Number.isFinite(x);
const diaDe = h => Math.floor((h + FUSO) / 24), hIni = d => d * 24 - FUSO;
const iso = d => new Date(d * 864e5).toISOString().slice(0, 10), deIso = s => Math.round(Date.parse(s + 'T00:00Z') / 864e5);
const espera = ms => new Promise(r => setTimeout(r, ms));
const lerJson = async (p, padrao) => { try { return JSON.parse(await readFile(p, 'utf8')) } catch { return padrao } };
const aviso = t => console.log(`::warning::${t}`);

/* ---------- INMET ---------- */
const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const numero = s => { s = (s ?? '').replace(/"/g, '').trim().replace(',', '.'); if (!s || /null|nan/i.test(s)) return null; const x = +s; return Number.isFinite(x) && x > -9000 ? x : null };
function coluna(h) {
  h = semAcento(h.replace(/"/g, '')); const ext = /MAX/.test(h) ? 1 : /MIN/.test(h) ? 2 : 0;
  if (/^\s*DATA/.test(h)) return 'data'; if (/^\s*HORA/.test(h)) return 'hora';
  if (/PRECIP|CHUVA/.test(h)) return 10; if (/RADIA/.test(h)) return 9;
  if (/RAJ/.test(h)) return 8; if (/VENTO/.test(h)) return /DIR/.test(h) ? 7 : 6;
  if (/ORVALHO/.test(h)) return ext ? -1 : 4; if (/PRESS/.test(h)) return ext || /MAR/.test(h) ? -1 : 5;
  if (/UMI/.test(h)) return ext ? -1 : 3; if (/TEMP/.test(h) && !/CPU|BATER/.test(h)) return ext; return -1;
}
const TABELA = ['data', 'hora', 0, 1, 2, 3, -1, -1, 4, -1, -1, 5, -1, -1, 6, 7, 8, 9, 10];
export function lerINMET(txt) {
  const ls = txt.replace(/^\ufeff/, '').split(/\r?\n/).filter(l => l.trim()), saida = [];
  const est = /COD(?:IGO|\.)?[^;:\n]*[;:]+\s*"?([A-Z]\d{3})/i.exec(semAcento(ls.slice(0, 12).join('\n')))?.[1];
  if (est && est !== 'A735') throw Error(`é da estação ${est}, não da A735`);
  const sep = ls.some(l => l.includes(';')) ? ';' : ls.some(l => l.includes('\t')) ? '\t' : ','; let cols = null;
  for (const l of ls) {
    const f = l.split(sep).map(x => x.replace(/"/g, '').trim());
    const m = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(f[0]) || /^(\d{2})\/(\d{2})\/(\d{4})/.exec(f[0]);
    if (!m) { const c = f.map(coluna); if (c.includes('data') && c.includes('hora') && c.length > 4 && c.filter(x => x === 0).length === 1) cols = c; continue }
    const mapa = cols && Math.abs(cols.length - f.length) < 2 ? cols : TABELA;
    const dt = m[1].length === 4 ? Date.UTC(m[1], m[2] - 1, m[3]) : Date.UTC(m[3], m[2] - 1, m[1]);
    const hs = f[mapa.indexOf('hora')] || '', hn = /:/.test(hs) ? parseInt(hs) : (x => x >= 100 ? Math.floor(x / 100) : x)(parseInt(hs.replace(/\D/g, '') || '0'));
    const r = Array(11).fill(null); mapa.forEach((c, i) => { if (typeof c === 'number' && c >= 0) { const x = numero(f[i]); if (x != null) r[c] = x } });
    if (r.some(x => x != null)) saida.push([dt / 36e5 + hn, r]);
  }
  if (!saida.length) throw Error('não tem leituras reconhecíveis');
  return saida;
}
async function observacoes() {
  const obs = new Map((await lerJson('dados/obs.json', [])).map(([h, ...r]) => [h, r]));
  for (const nome of (await readdir('inmet').catch(() => [])).filter(n => /\.(csv|txt)$/i.test(n)).sort()) {
    const b = await readFile('inmet/' + nome); let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { t = new TextDecoder('windows-1252').decode(b) }
    try { const xs = lerINMET(t); for (const [h, r] of xs) { const v = obs.get(h); obs.set(h, v ? r.map((x, i) => x ?? v[i] ?? null) : r) } console.log(`inmet/${nome}: ${xs.length} horas`) }
    catch (e) { aviso(`inmet/${nome} foi ignorado: ${e.message}`) }
  }
  const lista = [...obs].sort((a, b) => a[0] - b[0]);
  await writeFile('dados/obs.json', '[\n' + lista.map(([h, r]) => JSON.stringify([h, ...r])).join(',\n') + '\n]\n');
  return lista;
}

/* ---------- Open-Meteo ---------- */
async function pedir(params) {
  const u = `${BASE}/v1/forecast?latitude=${EST.lat}&longitude=${EST.lon}&elevation=${EST.alt}&timezone=America%2FSao_Paulo&timeformat=unixtime&${params}`;
  for (let t = 0; ; t++) {
    let r, j;
    try { r = await fetch(u, { signal: AbortSignal.timeout(120e3) }); j = await r.json().catch(() => null) } catch (e) { if (t >= 3) throw e; await espera(5e3 * (t + 1)); continue }
    const H = n => +r.headers.get(n);
    if (r.ok && j?.hourly) { // respeita o limite por minuto que o serviço informa
      if (r.headers.has('x-ratelimit-remaining') && H('x-ratelimit-remaining') < 1.5 * H('x-ratelimit-cost')) await espera(Math.min(61e3, Math.max(0, H('x-ratelimit-reset') * 1e3 - Date.now()) + 1e3));
      return j;
    }
    if (r.status < 500 && r.status !== 429) throw Error(j?.reason || `resposta ${r.status}`);
    if (t >= 3) throw Error(`resposta ${r.status}`);
    await espera(Math.min(120e3, 1e3 * (H('retry-after') || 30 * (t + 1))));
  }
}
const dias = new Map();
const abreDia = async d => { if (!dias.has(d)) dias.set(d, { ...(await lerJson(`dados/dias/${iso(d)}.json`, { em: 0, v: {} })), mudou: false }); return dias.get(d) };
async function guarda(h, api, modelo, lead, x) {
  if (!ok(x)) return; const d = diaDe(h), D = dias.get(d) || await abreDia(d);
  const a = ((D.v[api] ??= {})[modelo] ??= {})[lead] ??= Array(24).fill(null), i = h - hIni(d); if (a[i] !== x) { a[i] = x; D.mudou = true }
}
async function previsoes(a, b) { // dias a..b, todos os modelos, variáveis e antecedências
  let feitos = 0; const horas = VARS.flatMap(v => LEADS.map(l => l ? `${v}_previous_day${l}` : v)).join(',');
  for (const m of MODELOS) try {
    const { hourly: H } = await pedir(`hourly=${horas}&models=${m}&start_date=${iso(a)}&end_date=${iso(b)}`);
    for (const v of VARS) for (const l of LEADS) { const s = H[l ? `${v}_previous_day${l}` : v]; if (s) for (let i = 0; i < s.length; i++) await guarda(H.time[i] / 3600, v, m, l, s[i]) }
    feitos++;
  } catch (e) { aviso(`${m}, ${iso(a)} a ${iso(b)}: ${e.message}`) }
  if (feitos >= MODELOS.length - 2) for (let d = a; d <= b; d++) { const D = await abreDia(d); D.em = Math.floor(AGORA / 36e5); D.mudou = true }
  console.log(`previsões de ${iso(a)} a ${iso(b)}: ${feitos} de ${MODELOS.length} modelos`); return feitos;
}
async function rodadaWN3() { // antecedência N = última coleta feita pelo menos N×24 h antes
  const h0 = Math.ceil(AGORA / 36e5), d = diaDe(h0), vs = VARS.filter(v => v !== 'wind_gusts_10m');
  const { hourly: H } = await pedir(`hourly=${vs.join(',')}&models=${WN3}&start_date=${iso(d)}&end_date=${iso(d + 8)}`); let n = 0;
  for (let i = 0; i < H.time.length; i++) { const h = H.time[i] / 3600, l = Math.floor((h - h0) / 24); if (l >= 1 && l <= 7) for (const v of vs) if (ok(H[v]?.[i])) { await guarda(h, v, WN3, l, H[v][i]); n++ } }
  console.log(`WeatherNext 3: ${n} valores guardados para os próximos dias`);
}

/* ---------- site ---------- */
async function montar(lista, hoje) {
  await rm('_site', { recursive: true, force: true }); await mkdir('_site/dados', { recursive: true });
  await copyFile('index.html', '_site/index.html');
  const nomes = (await readdir('dados/dias')).filter(n => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort(), prontos = new Set, meses = {};
  for (const n of nomes) {
    const d = deIso(n.slice(0, 10)), D = await lerJson('dados/dias/' + n, null); if (!D) continue; if (D.em) prontos.add(d);
    const ym = n.slice(0, 7), d0 = deIso(ym + '-01');
    for (const v in D.v) for (const m in D.v[v]) for (const l in D.v[v][m]) { const s = (((meses[v] ??= {})[ym] ??= { t0: hIni(d0), d: {} }).d[m] ??= {})[l] ??= []; D.v[v][m][l].forEach((x, i) => { if (ok(x)) s[(d - d0) * 24 + i] = x }) }
  }
  for (const v in meses) { await mkdir(`_site/dados/m/${v}`, { recursive: true }); for (const ym in meses[v]) await writeFile(`_site/dados/m/${v}/${ym}.json`, JSON.stringify(meses[v][ym])) }
  await writeFile('_site/dados/obs.json', JSON.stringify(lista.map(([h, r]) => [h, ...r])));
  let de = hoje; while (prontos.has(de - 1)) de--;
  await writeFile('_site/dados/indice.json', JSON.stringify({ a735: 1, v: AGORA, geradoEm: AGORA, de: iso(de), ate: iso(prontos.has(hoje) ? hoje : hoje - 1), repo: process.env.GITHUB_REPOSITORY || '' }));
  console.log(`site montado: previsões de ${iso(de)} a ${iso(hoje)}, ${lista.length} horas medidas`);
}

async function principal() {
  await mkdir('dados/dias', { recursive: true });
  const lista = await observacoes(), agoraH = Math.floor(AGORA / 36e5), hoje = diaDe(agoraH);
  let bons = await previsoes(hoje - 3, hoje + 1);
  try { await rodadaWN3(); bons++ } catch (e) { aviso(`WeatherNext 3: ${e.message}`) }
  // dias com medição que ainda não têm previsão definitiva, do mais novo para o mais velho
  const falta = []; if (lista.length) for (let d = hoje - 4; d >= diaDe(lista[0][0] + 23) && falta.length < MAX_DIAS_ATRASADOS; d--) if ((await abreDia(d)).em < hIni(d) + 60) falta.push(d);
  while (falta.length) { const b = falta.shift(); let a = b; while (falta[0] === a - 1 && b - a < 29) a = falta.shift(); await previsoes(a, b) }
  for (const [d, D] of dias) if (D.mudou) { const v = Object.entries(D.v).map(([api, ms]) => `${JSON.stringify(api)}:{\n` + Object.entries(ms).flatMap(([m, ls]) => [`${JSON.stringify(m)}:{\n` + Object.entries(ls).map(([l, s]) => `"${l}":${JSON.stringify(s)}`).join(',\n') + '}']).join(',\n') + '}').join(',\n'); await writeFile(`dados/dias/${iso(d)}.json`, `{"em":${D.em},"v":{\n${v}\n}}\n`) }
  await montar(lista, hoje);
  if (!bons) { console.log('::error::Nenhuma consulta ao Open-Meteo funcionou. O site foi montado com o que já estava guardado.'); process.exitCode = process.env.GITHUB_ACTIONS ? 0 : 1 }
}
if (import.meta.main ?? process.argv[1]?.endsWith('robo.mjs')) await principal();
