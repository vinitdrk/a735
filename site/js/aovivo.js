// Busca direta no Open-Meteo, para quando a pessoa pede ou quando o robô se atrasa. Cobre só o que ainda pode ter mudado:
// os últimos 3 dias e os próximos 7. O resto do histórico já é definitivo nos arquivos do robô.
import { ANTECEDENCIAS, ESTACAO, MODELOS, SEM_RAJADA, VARIAVEIS, WN3 } from './config.js';
import { receberAoVivo } from './dados.js';
import { existe } from './numeros.js';
import { hoje, horaAgora, iso } from './tempo.js';

const ANTIGAS = 'https://previous-runs-api.open-meteo.com/v1/forecast';
const CONJUNTOS = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const JUNTOS = 4; // consultas ao mesmo tempo

async function pedir(rota, modelo, horarias) {
  const p = new URLSearchParams({
    latitude: ESTACAO.lat,
    longitude: ESTACAO.lon,
    elevation: ESTACAO.alt,
    timezone: 'America/Sao_Paulo',
    timeformat: 'unixtime',
    hourly: horarias,
    models: modelo,
    start_date: iso(hoje() - 3),
    end_date: iso(hoje() + 8),
  });
  const r = await fetch(`${rota}?${p}`, { signal: AbortSignal.timeout(30e3) });
  if (r.status === 429) throw new Pausa();
  const j = await r.json();
  if (!j.hourly) throw Error(j.reason || `O Open-Meteo respondeu ${r.status}.`);
  return j.hourly;
}
class Pausa extends Error {}

/**
 * @param v variável
 * @param aoAvancar (feitos, total)
 * @returns {Promise<{feitos: number, motivo: string}>} motivo, se algum modelo não veio: "rede", "pausa" ou o texto do serviço
 */
export async function buscarAoVivo(v, aoAvancar) {
  const { api } = VARIAVEIS[v];
  const fila = MODELOS.filter((m) => !SEM_RAJADA(m.id, api));
  const total = fila.length;
  let feitos = 0;
  let motivo = '';
  const nome = (l) => (l ? `${api}_previous_day${l}` : api);
  const operario = async () => {
    while (fila.length && !(motivo === 'rede' && !feitos)) {
      const { id } = fila.shift();
      try {
        const H = await pedir(ANTIGAS, id, ANTECEDENCIAS.map(nome).join(','));
        for (const l of ANTECEDENCIAS) if (H[nome(l)]?.some(existe)) receberAoVivo(api, id, l, H.time[0] / 3600, H[nome(l)]);
        feitos++;
      } catch (e) {
        if (e instanceof Pausa) motivo = 'pausa';
        else motivo = e instanceof TypeError || e.name === 'TimeoutError' ? 'rede' : e.message;
      }
      aoAvancar(feitos, total);
    }
  };
  await Promise.all(Array.from({ length: JUNTOS }, operario));
  if (feitos && api !== 'wind_gusts_10m') await rodadaNovaDoWN3(api).catch(() => {});
  return { feitos, motivo };
}

/** O servidor de conjuntos recebe o WeatherNext 3 cerca de um dia antes do outro. Vale para as horas que ainda vêm. */
async function rodadaNovaDoWN3(api) {
  const [H, G] = await Promise.all([pedir(CONJUNTOS, WN3, api), pedir(ANTIGAS, WN3, api)]);
  const agora = horaAgora();
  const juntas = H.time.map((t, i) => (t / 3600 >= agora && existe(H[api][i]) ? H[api][i] : (G[api]?.[i] ?? null)));
  receberAoVivo(api, WN3, 0, H.time[0] / 3600, juntas);
}
