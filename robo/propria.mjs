// A previsão do site: prepara os dados para a combinação (combina.mjs), anota o que foi publicado e escreve o resultado.
import { ANTECEDENCIAS, INICIO_PREVISOES } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';
import { deIso, diaDe, horaLocal, iso, primeiroDia } from '../site/js/tempo.js';
import { combinar } from './combina.mjs';
import { RODADA_VELHA } from './previsoes.mjs';
import { AGORA, AGORA_H, gravar, lerJson } from './util.mjs';

const LIVRO = 'dados/emitidas.json';
const ULTIMA = 'dados/previsao.json';
const EXTREMOS = [
  ['max', Math.max],
  ['min', Math.min],
];
/** Até que hora do próprio dia a previsão publicada ainda conta como previsão. */
const HORA_LIMITE = { max: 15, min: 6 };
const D0 = deIso(INICIO_PREVISOES);

const vazia = (n) => new Float32Array(n).fill(NaN);

/** Máxima e mínima de cada dia em cada modelo e antecedência, a partir dos meses de temperatura. */
function extremosPrevistos(meses, nd) {
  const F = { max: ANTECEDENCIAS.map(() => ({})), min: ANTECEDENCIAS.map(() => ({})) };
  for (const [mes, { d }] of Object.entries(meses))
    for (const [modelo, antecedencias] of Object.entries(d))
      for (const [l, serie] of Object.entries(antecedencias))
        for (let i = 0; i * 24 < serie.length; i++) {
          const dia = primeiroDia(mes) - D0 + i;
          if (dia < 0 || dia >= nd) continue;
          const horas = serie.slice(i * 24, i * 24 + 24).filter(existe);
          if (horas.length >= 22) for (const [v, f] of EXTREMOS) (F[v][l][modelo] ??= vazia(nd))[dia] = f(...horas);
        }
  return F;
}

/** Máxima e mínima medidas. O INMET dá os extremos da hora que terminou: o dia vai da 1h à meia-noite. */
function extremosMedidos(lista, nd) {
  const medido = { max: vazia(nd), min: vazia(nd) };
  const horas = new Uint8Array(nd);
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1) - D0;
    const max = r[1] ?? r[0];
    const min = r[2] ?? r[0];
    if (dia < 0 || dia >= nd || !existe(max) || !existe(min)) continue;
    medido.max[dia] = horas[dia] ? Math.max(medido.max[dia], max) : max;
    medido.min[dia] = horas[dia] ? Math.min(medido.min[dia], min) : min;
    horas[dia]++;
  }
  for (let d = 0; d < nd; d++) if (horas[d] < 20) medido.max[d] = medido.min[d] = NaN;
  return medido;
}

function mediana(lista) {
  const a = [...lista].sort((x, y) => x - y);
  const meio = a.length >> 1;
  return a.length % 2 ? a[meio] : (a[meio - 1] + a[meio]) / 2;
}

/** Quantos modelos preveem 1 mm ou mais, de quantos, e a mediana deles. */
function resumoDaChuva(mm) {
  const valores = Object.values(mm);
  return valores.length ? [valores.filter((x) => x >= 1).length, valores.length, +mediana(valores).toFixed(1)] : null;
}

/** Anota no livro o que está sendo publicado agora. A primeira previsão do dia fica mesmo se sair tarde. */
function anotar(livro, proximas, hoje) {
  const agora = horaLocal(AGORA_H);
  proximas.forEach((p, k) => {
    for (const [v, limite] of Object.entries(HORA_LIMITE)) {
      if (!p?.[v]) continue;
      const linha = (livro[v][k] ??= {});
      const dia = iso(hoje + k);
      if (agora < limite || linha[dia] == null) linha[dia] = p[v].v;
    }
  });
}

/**
 * @param meses meses de temperature_2m: { '2026-12': { d: { modelo: { antecedência: [...] } } } }
 * @param prox o que cada modelo prevê para hoje e os próximos 7 dias
 * @returns {{previsao: object, combinada: object}} a página Previsão e as séries para o ranking
 */
export async function previsaoPropria({ meses, lista, hoje, era5, prox, rodadas }) {
  const nd = hoje - D0;
  const livro = await lerJson(LIVRO, { max: {}, min: {} });
  const emitidas = { max: {}, min: {} };
  const cadaAnotacao = (f) => {
    for (const v of ['max', 'min'])
      for (const l in livro[v]) for (const dia in livro[v][l]) f(v, l, deIso(dia) - D0, livro[v][l][dia]);
  };
  cadaAnotacao((v, l, d, x) => {
    if (d < nd) (emitidas[v][l] ??= {})[d] = x;
  });

  const era = era5 && { max: [], min: [] };
  if (era5) for (const v of ['max', 'min']) era5.diario.era[v].forEach((x, i) => (era[v][i + era5.diario.d0 - D0] = x));

  const R = combinar({
    d0: D0,
    nd,
    F: extremosPrevistos(meses, nd),
    est: extremosMedidos(lista, nd),
    era,
    hoje: nd,
    prox,
    emitidas,
  });
  if (R.prox.some(Boolean)) {
    anotar(livro, R.prox, hoje);
    await gravar(LIVRO, `${JSON.stringify(livro, null, 1)}\n`);
  }
  // o que já foi publicado para hoje e adiante entra na série
  cadaAnotacao((v, l, d, x) => {
    const serie = R.serie[v][l];
    while (serie.length <= d) serie.push(null);
    serie[d] = x;
  });

  const umaCasa = (mm) => Object.fromEntries(Object.entries(mm).map(([m, x]) => [m, +x.toFixed(1)]));
  const atual = {
    em: AGORA,
    hoje: iso(hoje),
    rodadas,
    velha: RODADA_VELHA,
    prox: prox.map((p, k) => ({
      dia: iso(hoje + k),
      max: R.prox[k]?.max || null,
      min: R.prox[k]?.min || null,
      chuva: resumoDaChuva(p.mm),
      mm: umaCasa(p.mm),
    })),
  };
  // sem coleta agora, vale a última previsão, com a hora dela
  const temNova = Boolean(atual.prox[1]?.max);
  if (temNova) await gravar(ULTIMA, `${JSON.stringify(atual)}\n`);
  const publicada = temNova ? atual : await lerJson(ULTIMA, atual);
  const desde = Object.values(livro.max).flatMap(Object.keys).sort()[0] ?? null;
  return { previsao: { ...publicada, erro: R.erro, desde }, combinada: { d0: D0, serie: R.serie } };
}
