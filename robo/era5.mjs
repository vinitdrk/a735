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
