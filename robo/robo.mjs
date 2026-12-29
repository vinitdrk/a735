// Robô do site A735. Roda no GitHub Actions, sem dependências.
//   1. junta as medições da estação (transmitidas de hora em hora, arquivos anuais do INMET e CSVs da pasta inmet/)
//   2. completa os buracos da estação com o ERA5 ajustado a ela
//   3. coleta no Open-Meteo as previsões recentes, as próximas e as antigas que ainda faltam
//   4. combina os modelos numa previsão própria de máxima e mínima, de 8 dias, e numa estendida, de 15
//   5. monta a pasta _site/, que vai para o GitHub Pages
// Opção: --so-montar refaz o _site com o que já está guardado, sem usar a internet.
import { INICIO_PREVISOES } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';
import { deIso, diaDe } from '../site/js/tempo.js';
import { atualizarEra, completar, normalEra, semPluviometroTravado } from './era5.mjs';
import { montar } from './montar.mjs';
import { emOrdem, lerGuardadas, observacoes } from './observacoes.mjs';
import {
  BASTANTE,
  DIAS,
  DIAS_POR_CONSULTA,
  atualizarAIFSconjunto,
  buscarHistoricoDosNovos,
  coletar,
  coletarLonge,
  faltaDefinitiva,
  fotografarWN3,
  futuras,
  gravarDias,
  proximosDias,
  rodadas,
} from './previsoes.mjs';
import { AGORA, AGORA_H, SO_MONTAR, aviso, gravar, lerJson, semTempo } from './util.mjs';

const INICIO = deIso(INICIO_PREVISOES);
/** Dias antigos por execução; o resto fica para a próxima. */
const MAX_DIAS_ANTIGOS = Number(process.env.MAX_DIAS) || 300;

/** Dias com medição ou ERA5 que ainda não têm previsão definitiva, do mais novo para o mais velho. */
async function diasAntigos(lista, era5, hoje) {
  const horas = new Map();
  for (const [hora, r] of lista) if (existe(r[0])) horas.set(diaDe(hora), (horas.get(diaDe(hora)) || 0) + 1);
  const dias = new Set([...horas].filter(([d, n]) => n >= 12 && d >= INICIO).map(([d]) => d));
  if (era5) for (let d = INICIO; d <= diaDe(era5.ate - 23); d++) dias.add(d);
  const faltam = [];
  for (const d of [...dias].sort((x, y) => y - x)) if (d < hoje - 3 && (await faltaDefinitiva(d))) faltam.push(d);
  return faltam;
}

async function coletarAntigos(faltam, hoje) {
  if (faltam.length) console.log(`${faltam.length} dias ainda sem previsão guardada`);
  const fila = faltam.slice(0, MAX_DIAS_ANTIGOS);
  while (fila.length && !semTempo()) {
    const b = fila[0];
    let a = b;
    while (fila.length && b - fila[0] < DIAS_POR_CONSULTA) a = fila.shift();
    await coletar(a, b, hoje);
    await gravarDias();
  }
}

async function coletarTudo(hoje) {
  const rodada = await rodadas();
  const responderam = await coletar(hoje - 3, hoje + 8, hoje);
  await fotografarWN3(rodada.rotaWN3, hoje).catch((e) => aviso(`WeatherNext 3: ${e.message}`));
  await atualizarAIFSconjunto(hoje).catch((e) => aviso(`AIFS conjunto: ${e.message}`));
  await coletarLonge(hoje, rodada);
  const dias = await proximosDias(hoje, rodada, responderam);
  const [prox, longe] = [dias.slice(0, DIAS), dias.slice(DIAS)];
  // a página avisa quando faz tempo que não há uma coleta boa como esta
  if (responderam.size >= BASTANTE && Object.keys(prox[1].max).length >= BASTANTE)
    await gravar('dados/estado.json', `${JSON.stringify({ coletadoEm: AGORA })}\n`);
  await gravarDias();
  if (!responderam.size) {
    console.log('::error::Nenhuma consulta ao Open-Meteo funcionou. O site foi montado com o que já estava guardado.');
    process.exitCode = process.env.GITHUB_ACTIONS ? 0 : 1;
  }
  return { prox, longe, rodadas: rodada.horas };
}

const hoje = diaDe(AGORA_H);
let lista = SO_MONTAR ? emOrdem(await lerGuardadas()) : await observacoes();

let eras = [];
let era5 = null;
let normal = null;
try {
  eras = await atualizarEra();
  ({ lista } = semPluviometroTravado(lista, eras, (await lerJson('dados/longa/pluviometros-1998-2026.json', null))?.meses));
  era5 = completar(lista, eras, INICIO);
  normal = await normalEra();
} catch (e) {
  aviso(`ERA5: ${e.message}`);
}

let coleta = { prox: [], rodadas: {} };
if (SO_MONTAR) coleta.rodadas = (await lerJson('dados/previsao.json', {})).rodadas || {};
else {
  coleta = await coletarTudo(hoje);
  await buscarHistoricoDosNovos(hoje);
  await coletarAntigos(await diasAntigos(lista, era5, hoje), hoje);
}
await montar({ lista, hoje, eras, era5, normalEra: normal, ...coleta, futuras });
