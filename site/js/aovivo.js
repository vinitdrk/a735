// Busca direta, para quando a pessoa pede ou quando o robô se atrasa: previsões no Open-Meteo e leituras na rede da OMM.
// Cobre só o que ainda pode ter mudado: previsões dos últimos 3 dias e dos próximos 7, e o que a estação mediu depois da
// última coleta do robô. O resto do histórico já é definitivo nos arquivos dele.
import { AIFS_CONJUNTO, ANTECEDENCIAS, ESTACAO, MODELOS, SEM_RAJADA, VARIAVEIS, WN3 } from './config.js';
import { oIndice, receberAoVivo, receberLeituras } from './dados.js';
import { leiturasTransmitidas } from './estacao.js';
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

/** Horas que a estação mediu depois da última coleta do robô. */
export async function buscarLeituras() {
  const { leituras } = await leiturasTransmitidas((hora) => hora > oIndice().obsAte);
  receberLeituras(leituras);
  return leituras;
}

/**
 * @param v variável
 * @param aoAvancar (feitos, total)
 * @returns {Promise<{feitos: number, medidas: number, motivo: string}>} modelos que vieram, horas medidas novas e, se algum
 * modelo não veio, o motivo: "rede", "pausa" ou o texto do serviço
 */
export async function buscarAoVivo(v, aoAvancar) {
  const { api } = VARIAVEIS[v];
  const leituras = buscarLeituras().catch(() => []);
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
  if (feitos) await Promise.all([WN3, AIFS_CONJUNTO].map((id) => SEM_RAJADA(id, api) || rodadaNova(id, api).catch(() => {})));
  return { feitos, medidas: (await leituras).length, motivo };
}

/** O servidor de conjuntos troca a rodada das médias de cenários um dia ou mais antes do outro. Vale para as horas que ainda vêm. */
async function rodadaNova(id, api) {
  const [H, G] = await Promise.all([pedir(CONJUNTOS, id, api), pedir(ANTIGAS, id, api)]);
  const agora = horaAgora();
  const juntas = H.time.map((t, i) => (t / 3600 >= agora && existe(H[api][i]) ? H[api][i] : (G[api]?.[i] ?? null)));
  receberAoVivo(api, id, 0, H.time[0] / 3600, juntas);
}
