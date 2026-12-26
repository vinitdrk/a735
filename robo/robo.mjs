// Robô do site A735. Roda no GitHub Actions, sem dependências.
// 1. lê os arquivos anuais do INMET e os CSVs da pasta inmet/ e junta em dados/obs/<ano>.json
// 2. busca no Open-Meteo as previsões arquivadas e grava uma por dia em dados/dias/
// 3. guarda a rodada atual do WeatherNext 3 como previsão de 1 a 7 dias antes
// 4. completa os buracos da estação com o ERA5 ajustado a ela (dados/era5/ guarda o ERA5 como veio)
// 5. combina os modelos numa previsão própria de máxima e mínima e anota em dados/emitidas.json o que publicou
// 6. monta a pasta _site/, que vai para o GitHub Pages
import { readFile, writeFile, mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import { situacaoAno, csvDoAno } from './historico.mjs';
import { atualizarEra, completar } from './era5.mjs';
import { combinar } from './combina.mjs';

const EST = { lat: -21.0857, lon: -49.9204, alt: 408 }, FUSO = -3;
const WN3 = 'google_weathernext3_ensemble_mean', FUNDACAO = 2007;
const MODELOS = [WN3, 'ecmwf_ifs', 'ecmwf_aifs025_single', 'gfs_seamless', 'ncep_aigfs025', 'icon_seamless',
  'ukmo_seamless', 'gem_seamless', 'meteofrance_seamless', 'jma_seamless', 'cma_grapes_global'];
const VARS = ['temperature_2m', 'dew_point_2m', 'relative_humidity_2m', 'wind_speed_10m', 'wind_gusts_10m',
  'surface_pressure', 'precipitation', 'shortwave_radiation'];
const LEADS = [0, 1, 2, 3, 4, 5, 6, 7];
const MAX_DIAS_ATRASADOS = +process.env.MAX_DIAS || 300; // por execução; o resto fica para a próxima
const INICIO_PREVISOES = '2024-01-01'; // antes disso o Open-Meteo quase não tem arquivo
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
const LIMITES = [[-6, 46], [-6, 46], [-6, 46], [4, 100], [-25, 32], [900, 1000], [0, 60], [0, 360], [0, 70], [-20, 5000], [0, 150]];
const limpar = r => r.map((x, i) => x != null && x >= LIMITES[i][0] && x <= LIMITES[i][1] ? x : null);
const anoDe = h => new Date(h * 36e5).getUTCFullYear();
async function observacoes() {
  const obs = new Map(), mudou = new Set, por = (h, r) => { const v = obs.get(h), n = limpar(r).map((x, i) => x ?? v?.[i] ?? null); if (!v || n.some((x, i) => x !== v[i])) { obs.set(h, n); mudou.add(anoDe(h)) } };
  await mkdir('dados/obs', { recursive: true });
  for (const f of (await readdir('dados/obs')).filter(n => /^\d{4}\.json$/.test(n))) for (const [h, ...r] of await lerJson('dados/obs/' + f, [])) obs.set(h, r);
  for (const [h, ...r] of await lerJson('dados/obs.json', [])) por(h, r); await rm('dados/obs.json', { force: true });
  // arquivos anuais: os antigos são lidos uma vez; o do ano atual e o do anterior, quando o INMET os atualiza
  const reg = await lerJson('dados/inmet-anos.json', {}), atual = new Date(AGORA).getUTCFullYear();
  if (!process.env.SEM_INMET) for (let ano = FUNDACAO; ano <= atual; ano++) {
    if (reg[ano] && (ano < atual - 1 || AGORA - reg[ano].visto < 20 * 36e5)) continue;
    try {
      const s = await situacaoAno(ano); if (reg[ano] && reg[ano].tam === s.tam && reg[ano].data === s.data) { reg[ano].visto = AGORA; continue }
      const { nome, texto } = await csvDoAno(ano), xs = nome ? lerINMET(texto) : []; for (const [h, r] of xs) por(h, r);
      reg[ano] = { ...s, horas: xs.length, visto: AGORA }; console.log(`INMET ${ano}: ${xs.length} horas`);
    } catch (e) { aviso(`INMET ${ano}: ${e.message}`) }
  }
  await writeFile('dados/inmet-anos.json', JSON.stringify(reg, null, 1) + '\n');
  for (const nome of (await readdir('inmet').catch(() => [])).filter(n => /\.(csv|txt)$/i.test(n)).sort()) {
    const b = await readFile('inmet/' + nome); let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { t = new TextDecoder('windows-1252').decode(b) }
    try { const xs = lerINMET(t); for (const [h, r] of xs) por(h, r); console.log(`inmet/${nome}: ${xs.length} horas`) }
    catch (e) { aviso(`inmet/${nome} foi ignorado: ${e.message}`) }
  }
  const lista = [...obs].sort((a, b) => a[0] - b[0]);
  for (const ano of mudou) await writeFile(`dados/obs/${ano}.json`, '[\n' + lista.filter(x => anoDe(x[0]) === ano).map(([h, r]) => JSON.stringify([h, ...r])).join(',\n') + '\n]\n');
  return lista;
}
/* climatologia da própria estação: médias por mês, normal de todos os anos e recordes */
function climaEstacao(lista, extra) { // extra: dias completados pelo ERA5; os recordes usam só medições
  const D = new Map, rec = Array.from({ length: 12 }, () => [null, '', null, '']), mesAtual = iso(diaDe(AGORA / 36e5)).slice(0, 7), r2 = x => +x.toFixed(2);
  for (const [h, r] of lista) {
    const d = diaDe(h - 1), o = D.get(d) || D.set(d, { x: -99, n: 99, k: 0, c: 0, kc: 0 }).get(d), x = r[1] ?? r[0], n = r[2] ?? r[0], m = rec[new Date(d * 864e5).getUTCMonth()];
    if (ok(x)) { o.k++; o.x = Math.max(o.x, x); if (m[0] == null || x > m[0]) { m[0] = x; m[1] = iso(d) } }
    if (ok(n)) { o.n = Math.min(o.n, n); if (m[2] == null || n < m[2]) { m[2] = n; m[3] = iso(d) } }
    if (ok(r[10])) { o.c += r[10]; o.kc++ }
  }
  const media = a => a.length ? r2(a.reduce((s, x) => s + x, 0) / a.length) : null;
  const resumo = ex => { // por mês: [máxima, mínima, chuva, dias, dias do ERA5 na temperatura, dias do ERA5 na chuva]
    const M = {}, novo = d => M[iso(d).slice(0, 7)] ??= { x: 0, n: 0, k: 0, c: 0, kc: 0, e: 0, ec: 0 };
    for (const [d, o] of D) { const g = novo(d); if (o.k >= 20) { g.x += o.x; g.n += o.n; g.k++ } if (o.kc >= 20) { g.c += o.c; g.kc++ } }
    for (const [d, [x, n, c]] of ex || []) { const g = novo(d), o = D.get(d); if (x != null && n != null && !(o?.k >= 20)) { g.x += x; g.n += n; g.k++; g.e++ } if (c != null && !(o?.kc >= 20)) { g.c += c; g.kc++; g.ec++ } }
    const m = {}; for (const ym of Object.keys(M).sort()) { const g = M[ym]; if (g.k) m[ym] = [r2(g.x / g.k), r2(g.n / g.k), g.kc >= 25 ? r2(g.c) : null, g.k, g.e, g.ec] }
    const n = rec.map((_, i) => { const c = Object.entries(m).filter(([k, v]) => +k.slice(5) === i + 1 && v[3] >= 25 && k < mesAtual).map(x => x[1]); return [media(c.map(v => v[0])), media(c.map(v => v[1])), media(c.map(v => v[2]).filter(ok)), c.length] });
    return { n, m };
  };
  const so = resumo(), com = extra && resumo(extra);
  return { ...so, ...(com ? { nc: com.n, mc: com.m } : {}), rec, de: lista.length ? iso(diaDe(lista[0][0])) : '', ate: lista.length ? iso(diaDe(lista.at(-1)[0])) : '' };
}

/* ---------- Open-Meteo ---------- */
async function pedir(params, rota = `${BASE}/v1/forecast`) {
  const u = `${rota}?latitude=${EST.lat}&longitude=${EST.lon}&elevation=${EST.alt}&timezone=America%2FSao_Paulo&timeformat=unixtime&${params}`;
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
async function gravarDias() {
  for (const [d, D] of dias) if (D.mudou) {
    const v = Object.entries(D.v).map(([api, ms]) => `${JSON.stringify(api)}:{\n` + Object.entries(ms).map(([m, ls]) => `${JSON.stringify(m)}:{\n` + Object.entries(ls).map(([l, s]) => `"${l}":${JSON.stringify(s)}`).join(',\n') + '}').join(',\n') + '}').join(',\n');
    await writeFile(`dados/dias/${iso(d)}.json`, `{"em":${D.em},"v":{\n${v}\n}}\n`);
  }
  dias.clear();
}
/* rodada mais recente de cada modelo: onde o Open-Meteo publica a hora dela */
const ENS = process.env.ENS_BASE || 'https://ensemble-api.open-meteo.com', META = { [WN3]: 'google_weathernext3_station_ensemble_mean', gfs_seamless: 'ncep_gfs013', icon_seamless: 'dwd_icon', ukmo_seamless: 'ukmo_global_deterministic_10km', gem_seamless: 'cmc_gem_gdps_15km', meteofrance_seamless: 'meteofrance_arpege_world025', jma_seamless: 'jma_gsm' };
const VELHA = 36; // horas: rodada mais velha que isso não entra na previsão combinada
let rotaWN3; // o servidor de conjuntos costuma ter o WeatherNext 3 um dia antes do servidor de previsões antigas
async function rodadas() { // {modelo: hora da rodada, em horas desde 1970}
  const ler = async (base, m) => { for (let t = 0; ; t++) try { const j = await (await fetch(`${base}/data/${META[m] || m}/static/meta.json`, { signal: AbortSignal.timeout(30e3) })).json(); return j.last_run_initialisation_time ? j.last_run_initialisation_time / 3600 : null } catch (e) { if (t >= 2) return null; await espera(3e3 * (t + 1)) } };
  const R = {}; for (const m of MODELOS) R[m] = await ler(BASE, m);
  const e = await ler(ENS, WN3); rotaWN3 = undefined; if (ok(e) && e >= (R[WN3] ?? 0)) { R[WN3] = e; rotaWN3 = `${ENS}/v1/ensemble` }
  console.log('rodadas: ' + MODELOS.map(m => `${m.split('_').slice(0, 2).join('_')} ${ok(R[m]) ? new Date(R[m] * 36e5).toISOString().slice(5, 13) + 'Z' : '?'}`).join(', ')); return R;
}
async function rodadaWN3() { // antecedência N = última coleta feita pelo menos N×24 h antes
  const h0 = Math.ceil(AGORA / 36e5), d = diaDe(h0), vs = VARS.filter(v => v !== 'wind_gusts_10m');
  const { hourly: H } = await pedir(`hourly=${vs.join(',')}&models=${WN3}&start_date=${iso(d)}&end_date=${iso(d + 8)}`, rotaWN3); let n = 0;
  for (let i = 0; i < H.time.length; i++) { const h = H.time[i] / 3600, l = Math.floor((h - h0) / 24); if (l >= 1 && l <= 7) for (const v of vs) if (ok(H[v]?.[i])) { await guarda(h, v, WN3, l, H[v][i]); n++ } }
  console.log(`WeatherNext 3: ${n} valores guardados para os próximos dias`);
}

/* ---------- previsão combinada ---------- */
async function proximos(hoje, rod) { // rodada mais recente de cada modelo para hoje e os próximos 7 dias
  const P = Array.from({ length: 8 }, () => ({ max: {}, min: {}, mm: {} }));
  for (const m of MODELOS) try {
    const { hourly: H } = await pedir(`hourly=temperature_2m,precipitation&models=${m}&start_date=${iso(hoje)}&end_date=${iso(hoje + 8)}`, m === WN3 ? rotaWN3 : undefined), t0 = H.time[0] / 3600;
    if (ok(rod[m]) && AGORA / 36e5 - rod[m] > VELHA) { aviso(`${m}: rodada com mais de ${VELHA} h, fora da combinada`); continue }
    for (let k = 0; k < 8; k++) {
      const i = hIni(hoje + k) - t0, T = H.temperature_2m?.slice(i, i + 24).filter(ok) || [], C = H.precipitation?.slice(i + 1, i + 25).filter(ok) || [];
      if (T.length >= 22) { P[k].max[m] = Math.max(...T); P[k].min[m] = Math.min(...T) } if (C.length >= 22) P[k].mm[m] = C.reduce((s, x) => s + x, 0);
    }
  } catch (e) { aviso(`próximos dias, ${m}: ${e.message}`) }
  return P;
}
async function previsaoPropria(T, lista, hoje, est, prox, rod) { // T: meses de temperature_2m já lidos
  const d0 = deIso(INICIO_PREVISOES), nd = hoje - d0, F = { max: [], min: [] };
  for (const l of LEADS) { F.max[l] = {}; F.min[l] = {} }
  for (const ym in T) for (const m in T[ym].d) for (const l in T[ym].d[m]) { const s = T[ym].d[m][l], ini = deIso(ym + '-01') - d0;
    for (let i = 0; i * 24 < s.length; i++) { const d = ini + i; if (d < 0 || d >= nd) continue; const xs = s.slice(i * 24, i * 24 + 24).filter(ok); if (xs.length < 22) continue;
      for (const [v, f] of [['max', Math.max], ['min', Math.min]]) (F[v][l][m] ??= new Float32Array(nd).fill(NaN))[d] = f(...xs) } }
  const E = { max: new Float32Array(nd).fill(NaN), min: new Float32Array(nd).fill(NaN) }, n = new Map;
  for (const [h, r] of lista) { const d = diaDe(h - 1) - d0; if (d < 0 || d >= nd) continue; const x = r[1] ?? r[0], y = r[2] ?? r[0]; if (!ok(x) || !ok(y)) continue; const o = n.get(d) || n.set(d, [0, -99, 99]).get(d); o[0]++; o[1] = Math.max(o[1], x); o[2] = Math.min(o[2], y) }
  for (const [d, [k, x, y]] of n) if (k >= 20) { E.max[d] = x; E.min[d] = y }
  const era = est && { max: [], min: [] }; if (est) for (const v of ['max', 'min']) est.diario.era[v].forEach((x, i) => { const d = i + est.diario.d0 - d0; if (d >= 0) era[v][d] = x });
  const livro = await lerJson('dados/emitidas.json', { max: {}, min: {} }), emitidas = { max: {}, min: {} };
  for (const v of ['max', 'min']) for (const l in livro[v]) for (const dia in livro[v][l]) { const d = deIso(dia) - d0; if (d < nd) (emitidas[v][l] ??= {})[d] = livro[v][l][dia] }
  const R = combinar({ d0, nd, F, est: E, era, hoje: nd, prox, emitidas }), hora = ((Math.floor(AGORA / 36e5) + FUSO) % 24 + 24) % 24;
  R.prox.forEach((p, k) => { for (const [v, limite] of [['max', 15], ['min', 6]]) if (p?.[v]) { const L = livro[v][k] ??= {}, dia = iso(hoje + k); if (hora < limite || L[dia] == null) L[dia] = p[v].v } });
  if (R.prox.some(Boolean)) await writeFile('dados/emitidas.json', JSON.stringify(livro, null, 1) + '\n');
  for (const v of ['max', 'min']) for (const l in livro[v]) for (const dia in livro[v][l]) { const S = R.serie[v][l], i = deIso(dia) - d0; while (S.length <= i) S.push(null); S[i] = livro[v][l][dia] } // o que já foi publicado para hoje e adiante
  const med = a => { a = [...a].sort((x, y) => x - y); return a.length ? a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2 : null };
  let futuro = { em: AGORA, hoje: iso(hoje), rodadas: rod, velha: VELHA, prox: prox.map((p, k) => { const c = Object.values(p.mm); return { dia: iso(hoje + k), max: R.prox[k]?.max || null, min: R.prox[k]?.min || null, chuva: c.length ? [c.filter(x => x >= 1).length, c.length, +med(c).toFixed(1)] : null, mm: Object.fromEntries(Object.entries(p.mm).map(([m, x]) => [m, +x.toFixed(1)])) } }) };
  if (futuro.prox[1]?.max) await writeFile('dados/previsao.json', JSON.stringify(futuro) + '\n'); else futuro = await lerJson('dados/previsao.json', futuro); // sem coleta agora: mantém a última previsão, com a hora dela
  const primeira = Object.values(livro.max).flatMap(o => Object.keys(o)).sort()[0];
  return { d0, serie: R.serie, erro: R.erro, desde: primeira, ...futuro };
}

/* ---------- site ---------- */
async function montar(lista, hoje, comObs, est, prox, rod) {
  await rm('_site', { recursive: true, force: true }); await mkdir('_site/dados', { recursive: true });
  await copyFile('index.html', '_site/index.html');
  const nomes = (await readdir('dados/dias')).filter(n => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort(), prontos = new Set, meses = {}, inicio = {};
  for (const n of nomes) {
    const d = deIso(n.slice(0, 10)), D = await lerJson('dados/dias/' + n, null); if (!D) continue; if (D.em) prontos.add(d);
    const ym = n.slice(0, 7), d0 = deIso(ym + '-01');
    for (const v in D.v) for (const m in D.v[v]) if (MODELOS.includes(m)) for (const l in D.v[v][m]) { // modelos aposentados ficam guardados, mas fora do site
      const s = (((meses[v] ??= {})[ym] ??= { t0: hIni(d0), d: {} }).d[m] ??= {})[l] ??= []; D.v[v][m][l].forEach((x, i) => { if (ok(x)) { s[(d - d0) * 24 + i] = x; if (m === WN3 && v === 'temperature_2m') inicio[l] = Math.min(inicio[l] ?? 1e9, hIni(d) + i) } }) }
  }
  for (const v in meses) { await mkdir(`_site/dados/m/${v}`, { recursive: true }); for (const ym in meses[v]) await writeFile(`_site/dados/m/${v}/${ym}.json`, JSON.stringify(meses[v][ym])) }
  await mkdir('_site/dados/obs', { recursive: true }); const anos = [];
  for (const f of (await readdir('dados/obs')).filter(n => /^\d{4}\.json$/.test(n)).sort()) { anos.push(+f.slice(0, 4)); await writeFile('_site/dados/obs/' + f, JSON.stringify(await lerJson('dados/obs/' + f, []))) }
  await writeFile('_site/dados/estacao.json', JSON.stringify(climaEstacao(lista, est?.dias)));
  await mkdir('_site/dados/era', { recursive: true }); for (const ano in est?.horas || {}) await writeFile(`_site/dados/era/${ano}.json`, JSON.stringify(est.horas[ano]));
  let comb = false; try { await writeFile('_site/dados/combinada.json', JSON.stringify(await previsaoPropria(meses.temperature_2m || {}, lista, hoje, est, prox || [], rod || {}))); comb = true } catch (e) { aviso(`previsão combinada: ${e.message}`) }
  const min = deIso(INICIO_PREVISOES); let de = hoje; while (de > min && (prontos.has(de - 1) || !comObs.has(de - 1))) de--; while (de < hoje && !prontos.has(de)) de++;
  await writeFile('_site/dados/indice.json', JSON.stringify({ a735: 2, v: AGORA, geradoEm: AGORA, coletadoEm: (await lerJson('dados/estado.json', {})).coletadoEm || null, de: iso(de), ate: iso(prontos.has(hoje) ? hoje : hoje - 1), anos, comb, obsDe: lista[0]?.[0], obsAte: lista.at(-1)?.[0], ...(est ? { eraAte: est.ate, anosEra: Object.keys(est.horas).map(Number) } : {}), inicio, repo: process.env.GITHUB_REPOSITORY || '' }));
  console.log(`site montado: previsões de ${iso(de)} a ${iso(hoje)}, ${lista.length} horas medidas${est ? `, ${est.nh} completadas pelo ERA5` : ''}`);
}

async function principal() {
  await mkdir('dados/dias', { recursive: true });
  const lista = await observacoes(), agoraH = Math.floor(AGORA / 36e5), hoje = diaDe(agoraH);
  let est = null; try { est = completar(lista, await atualizarEra(EST, AGORA, FUNDACAO, aviso), deIso(INICIO_PREVISOES)) } catch (e) { aviso(`ERA5: ${e.message}`) }
  const rod = await rodadas(), feitos = await previsoes(hoje - 3, hoje + 1); let bons = feitos;
  try { await rodadaWN3(); bons++ } catch (e) { aviso(`WeatherNext 3: ${e.message}`) }
  const prox = await proximos(hoje, rod), estado = await lerJson('dados/estado.json', {}); // coleta boa: previsões recentes e próximos dias, com no máximo 2 modelos faltando
  if (feitos >= MODELOS.length - 2 && Object.keys(prox[1].max).length >= MODELOS.length - 2) { estado.coletadoEm = AGORA; await writeFile('dados/estado.json', JSON.stringify(estado) + '\n') }
  await gravarDias();
  // dias com medição ou ERA5 que ainda não têm previsão definitiva, do mais novo para o mais velho, em blocos de até 30 dias
  const conta = new Map; for (const [h, r] of lista) if (ok(r[0])) conta.set(diaDe(h), (conta.get(diaDe(h)) || 0) + 1);
  const comObs = new Set([...conta].filter(([d, k]) => k >= 12 && d >= deIso(INICIO_PREVISOES)).map(x => x[0])), falta = [];
  if (est) for (let d = deIso(INICIO_PREVISOES); d <= diaDe(est.ate - 23); d++) comObs.add(d);
  for (const d of [...comObs].sort((x, y) => y - x)) if (d < hoje - 3 && (await lerJson(`dados/dias/${iso(d)}.json`, { em: 0 })).em < hIni(d) + 60) falta.push(d);
  if (falta.length) console.log(`${falta.length} dias ainda sem previsão guardada`);
  for (const fila = falta.slice(0, MAX_DIAS_ATRASADOS); fila.length;) { const b = fila[0]; let a = b; while (fila.length && b - fila[0] < 30) a = fila.shift(); await previsoes(a, b); await gravarDias() }
  await montar(lista, hoje, comObs, est, prox, rod);
  if (!bons) { console.log('::error::Nenhuma consulta ao Open-Meteo funcionou. O site foi montado com o que já estava guardado.'); process.exitCode = process.env.GITHUB_ACTIONS ? 0 : 1 }
}
if (import.meta.main ?? process.argv[1]?.endsWith('robo.mjs')) await principal();
