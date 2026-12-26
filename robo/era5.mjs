// Reanálise ERA5 do Open-Meteo no ponto da A735, guardada por ano em dados/era5/<ano>.json
import { readFile, writeFile, mkdir } from 'node:fs/promises';

export const COLUNAS = ['temperature_2m', 'dew_point_2m', 'relative_humidity_2m', 'surface_pressure', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'shortwave_radiation', 'precipitation'];
const FONTE = process.env.ERA_BASE || 'https://archive-api.open-meteo.com', ATRASO = 5; // o ERA5 sai uns 5 dias depois
const espera = ms => new Promise(r => setTimeout(r, ms)), iso = ms => new Date(ms).toISOString().slice(0, 10);

async function pedir(est, a, b) {
  const u = `${FONTE}/v1/archive?latitude=${est.lat}&longitude=${est.lon}&elevation=${est.alt}&start_date=${a}&end_date=${b}&hourly=${COLUNAS.join(',')}&models=era5_seamless&timeformat=unixtime`;
  for (let t = 0; ; t++) {
    let r, j; try { r = await fetch(u, { signal: AbortSignal.timeout(180e3) }); j = await r.json().catch(() => null) } catch (e) { if (t >= 3) throw e; await espera(5e3 * (t + 1)); continue }
    if (r.ok && j?.hourly) return j.hourly;
    if ((r.status < 500 && r.status !== 429) || t >= 3) throw Error(j?.reason || `resposta ${r.status}`);
    await espera(Math.min(120e3, 1e3 * (+r.headers.get('retry-after') || 40 * (t + 1))));
  }
}
/* completa os arquivos: anos fechados uma vez; no ano corrente (e no anterior, em janeiro) só o que falta */
export async function atualizarEra(est, agora, desde, aviso = console.log) {
  await mkdir('dados/era5', { recursive: true }); const hoje = Math.floor(agora / 864e5), saida = {};
  for (let ano = desde; ano <= new Date(agora).getUTCFullYear(); ano++) {
    const arq = `dados/era5/${ano}.json`, t0 = Date.UTC(ano, 0, 1) / 36e5, fim = Date.UTC(ano + 1, 0, 1) / 36e5;
    let A = null; try { A = JSON.parse(await readFile(arq, 'utf8')) } catch { }
    A ??= { t0, visto: 0, ate: t0 - 1, v: COLUNAS.map(() => []) };
    if (A.ate < fim - 1 && (hoje - ATRASO) * 24 + 23 > A.ate && agora - A.visto > 20 * 36e5) try {
      const a = Math.max(t0, A.ate - 72), b = Math.min(fim - 1, hoje * 24 - 1), H = await pedir(est, iso(a * 36e5), iso(b * 36e5));
      COLUNAS.forEach((c, k) => H[c].forEach((x, i) => { if (x != null) A.v[k][H.time[i] / 3600 - t0] = x }));
      A.ate = t0 - 1 + A.v[0].length; A.visto = agora; for (const v of A.v) for (let i = 0; i < A.v[0].length; i++) v[i] ??= null;
      await writeFile(arq, `{"t0":${A.t0},"visto":${A.visto},"ate":${A.ate},"v":[\n${A.v.map(v => JSON.stringify(v)).join(',\n')}\n]}\n`); console.log(`ERA5 ${ano}: até ${iso(A.ate * 36e5)}`);
    } catch (e) { aviso(`ERA5 ${ano}: ${e.message}`) }
    saida[ano] = A;
  }
  return saida;
}

/* Completa os buracos da estação com o ERA5 ajustado a ela.
   O ajuste é o desvio médio entre a A735 e o ERA5 na mesma hora do dia, nos dias que têm os dois. Pesa mais quem está
   na mesma época do ano (desvio de 20 dias) e nos anos próximos. Vento, rajada e radiação usam razão; a chuva entra como está. */
const FUSO = 3, COL = [[0, 0, 1], [1, 0, 1], [2, 0, 1], [3, 2, 1], [4, 1, 1], [5, 3, 1], [6, 4, 1 / 3.6, 'razao'], [8, 6, 1 / 3.6, 'razao'], [9, 7, 3.6, 'razao'], [10, 8, 1, 'cru']];
const PISO = [-6, -6, -6, 4, -25, 900, 0, 0, 0, 0, 0], TETO = [46, 46, 46, 100, 32, 1000, 60, 360, 70, 5000, 150];
export function completar(lista, eras, desdeDia, r1 = x => +x.toFixed(1)) {
  const anos = Object.values(eras).filter(a => a.v[0].length); if (!anos.length || !lista.length) return null;
  const h0 = anos[0].t0, d0 = Math.ceil((h0 - FUSO) / 24), nd = Math.floor((anos.at(-1).ate + 1 - FUSO) / 24) - d0, base = d0 * 24 + FUSO;
  const E = COLUNAS.map(() => new Float32Array(nd * 24 + 24).fill(NaN)), S = Array.from({ length: 11 }, () => new Float32Array(nd * 24 + 24).fill(NaN));
  for (const a of anos) a.v.forEach((v, k) => v.forEach((x, i) => { const j = a.t0 + i - base; if (x != null && j >= 0 && j < E[k].length) E[k][j] = x }));
  for (const [h, r] of lista) { const j = h - base; if (j >= 0 && j < S[0].length) for (let c = 0; c < 11; c++) if (r[c] != null) S[c][j] = r[c] }
  const ini = Math.max(0, Math.floor((lista[0][0] - base) / 24) + 1), vizinhos = (d, fora = 0) => { // dias de treino e pesos
    const o = []; for (let an = -6; an <= 6; an++) { const c = Math.round(d + an * 365.25); for (let j = Math.max(ini, c - 60); j <= Math.min(nd - 1, c + 60); j++) if (Math.abs(j - d) > fora) o.push([j, Math.exp(-.5 * ((j - d - an * 365.25) / 20) ** 2 - Math.abs(an) / 1.5)]) } return o };
  // hora a hora, para comparar com as previsões
  const horas = {}; let nh = 0;
  for (let d = Math.max(ini, desdeDia - d0); d < nd; d++) {
    const falta = COL.map(([c, e]) => { const hs = []; for (let i = 0; i < 24; i++) { const j = d * 24 + i, x = E[e][j]; if (S[c][j] !== S[c][j] && x === x && !(c === 9 && x <= 0)) hs.push(i) } return hs });
    if (!falta.some(f => f.length)) continue; const viz = vizinhos(d), R = Array.from({ length: 24 }, () => Array(11).fill(null));
    COL.forEach(([c, e, k, modo], q) => { for (const i of falta[q]) {
      let x = E[e][d * 24 + i] * k;
      if (modo !== 'cru') { let a = 0, b = 0, n = 0; for (const [j, w] of viz) { const s = S[c][j * 24 + i], y = E[e][j * 24 + i] * k; if (s === s && y === y) { if (modo) { a += w * s; b += w * y } else { a += w * (s - y); b += w } n++ } } if (n < 15 || !(b > 0)) continue; x = modo ? x * a / b : x + a / b }
      R[i][c] = r1(Math.min(TETO[c], Math.max(PISO[c], x))) } });
    R.forEach((r, i) => { if (!r.some(x => x != null)) return; const j = d * 24 + i, T = r[0] ?? (S[0][j] === S[0][j] ? S[0][j] : null);
      if (T != null) { if (r[1] != null) r[1] = Math.max(r[1], T); if (r[2] != null) r[2] = Math.min(r[2], T); if (r[4] != null) r[4] = Math.min(r[4], T) }
      const h = base + j; (horas[new Date(h * 36e5).getUTCFullYear()] ??= []).push([h, ...r]); nh++ });
  }
  // máxima, mínima e chuva de cada dia, para a climatologia (horas +1 a +24, como na estação)
  const dia = (A, B, f) => { const o = new Float32Array(nd).fill(NaN); for (let d = 0; d < nd; d++) { let v = NaN, n = 0; for (let i = 1; i <= 24; i++) { let x = A[d * 24 + i]; if (x !== x && B) x = B[d * 24 + i]; if (x === x) { v = n ? f(v, x) : x; n++ } } if (n >= 20) o[d] = v } return o };
  const soma = (a, b) => a + b, ex = dia(E[0], null, Math.max), en = dia(E[0], null, Math.min), ec = dia(E[8], null, soma), sx = dia(S[1], S[0], Math.max), sn = dia(S[2], S[0], Math.min), sc = dia(S[10], null, soma), dias = new Map;
  for (let d = ini; d < nd; d++) { if (sx[d] === sx[d] && sc[d] === sc[d]) continue; const o = [null, null, null], viz = sx[d] === sx[d] ? null : vizinhos(d);
    if (viz) [[sx, ex], [sn, en]].forEach(([s, e], k) => { let a = 0, b = 0; for (const [j, w] of viz) if (s[j] === s[j] && e[j] === e[j]) { a += w * (s[j] - e[j]); b += w } if (b > 0 && e[d] === e[d]) o[k] = e[d] + a / b });
    if (sc[d] !== sc[d] && ec[d] === ec[d]) o[2] = ec[d]; if (o.some(x => x != null)) dias.set(d + d0, o) }
  // régua diária da previsão combinada: ERA5 ajustado sem olhar os 8 dias vizinhos, como se a estação não tivesse medido
  const p0 = Math.max(ini, desdeDia - d0), n = nd - p0, era = { max: Array(n).fill(NaN), min: Array(n).fill(NaN) };
  for (let d = p0; d < nd; d++) { const viz = vizinhos(d, 8); [[sx, ex, era.max], [sn, en, era.min]].forEach(([s, e, o]) => { let a = 0, b = 0; for (const [j, w] of viz) if (s[j] === s[j] && e[j] === e[j]) { a += w * (s[j] - e[j]); b += w } if (b > 0 && e[d] === e[d]) o[d - p0] = e[d] + a / b }) }
  return { horas, dias, ate: anos.at(-1).ate, nh, diario: { d0: p0 + d0, era } };
}
