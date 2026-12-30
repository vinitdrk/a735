// A previsão do site: prepara os dados para a combinação (combina.mjs), anota o que foi publicado e escreve o resultado.
import { ANTECEDENCIAS, COL, INICIO_PREVISOES, MODELOS } from '../site/js/config.js';
import { comMedicoes } from '../site/js/dodia.js';
import { existe } from '../site/js/numeros.js';
import { deIso, diaDe, horaLocal, iso, partes, primeiroDia } from '../site/js/tempo.js';
import { avisos } from './avisos.mjs';
import { CHOVE, calibrar, choveu, choveuForte, errosNaChuva, ponderar } from './chuva.mjs';
import { combinar } from './combina.mjs';
import { RESUMOS, resumirDia } from './dia.mjs';
import { receitaDoDia } from './dodia.mjs';
import { estender, somarChuva } from './estendida.mjs';
import { alertasPassados } from './passados.mjs';
import { RODADA_VELHA } from './previsoes.mjs';
import { AGORA, AGORA_H, gravar, lerJson } from './util.mjs';

const LIVRO = 'dados/emitidas.json';
const ULTIMA = 'dados/previsao.json';
/** O que a previsão estendida disse, para conferir depois: { max: { dias antes: { dia: valor } }, min, chuva }. */
const LIVRO_ESTENDIDA = 'dados/estendida.json';
/** Até que hora do próprio dia a previsão publicada ainda conta como previsão. */
const HORA_LIMITE = { max: 15, min: 6, chuva: 6 };
const D0 = deIso(INICIO_PREVISOES);

const vazia = (n) => new Float32Array(n).fill(NaN);

/** Resume os dias previstos em cada antecedência e modelo: saida[resumo][antecedência][modelo] = Float32Array(nd). */
function resumirPrevisoes(meses, nd) {
  const saida = {};
  for (const [nome, { api, comeca }] of Object.entries(RESUMOS)) {
    saida[nome] = ANTECEDENCIAS.map((l) =>
      Object.fromEntries(
        Object.entries(seguidas(meses[api], l, nd)).map(([modelo, serie]) => {
          const horasDe = (d) => serie.subarray(d * 24 + comeca, d * 24 + comeca + 24).filter(existe);
          return [modelo, Float32Array.from({ length: nd }, (_, d) => resumirDia(nome, horasDe(d)) ?? NaN)];
        }),
      ),
    );
  }
  return saida;
}

/** Emenda os meses de cada modelo, desde o primeiro dia, para o dia poder terminar na primeira hora do mês seguinte. */
function seguidas(meses, antecedencia, nd) {
  const series = {};
  for (const [mes, { d }] of Object.entries(meses || {}))
    for (const [modelo, { [antecedencia]: horas }] of Object.entries(d)) {
      if (!horas) continue;
      const serie = (series[modelo] ??= vazia(nd * 24 + 24));
      const inicio = (primeiroDia(mes) - D0) * 24;
      horas.forEach((x, i) => {
        if (existe(x) && inicio + i >= 0 && inicio + i < serie.length) serie[inicio + i] = x;
      });
    }
  return series;
}

/** As médias de vários cenários ficam de fora: espalham a chuva por mais dias do que ela cai. */
const SEM_CONJUNTO = MODELOS.filter((m) => !m.conjunto).map((m) => m.id);
/** Com 7 dias de antecedência só quatro modelos têm radiação, e às vezes um deles falha. */
const MIN_MODELOS = 3;
/** Média dos modelos de cenário único, depois de passar cada valor por f; NaN com poucos deles. */
function mediaDe(valorDe, f = (x) => x) {
  const valores = SEM_CONJUNTO.map(valorDe).filter(existe);
  return valores.length >= MIN_MODELOS ? valores.reduce((s, x) => s + f(x), 0) / valores.length : NaN;
}

/** Temperatura que os modelos previam no próprio dia para cada hora, de 0 a 24, até hoje: curvas[dia][hora]. */
function curvasDoDia(meses, nd) {
  const series = seguidas(meses.temperature_2m, 0, nd + 1);
  return Array.from({ length: nd + 1 }, (_, d) => Array.from({ length: 25 }, (__, h) => mediaDe((m) => series[m]?.[d * 24 + h])));
}

/** O tempo previsto para um dia, na média dos modelos: fração que prevê chuva, radiação, ponto de orvalho e vento da madrugada. */
function tempoPrevisto(valorDe) {
  const media = (resumo, f) => mediaDe((m) => valorDe(resumo, m), f);
  return {
    chuva: media('mm', (x) => (x >= CHOVE ? 1 : 0)),
    sol: media('sol'),
    orvalho: media('orvalho'),
    vento: media('vento'),
  };
}

/** Máxima, mínima e menor umidade medidas. O INMET dá os extremos da hora que terminou: o dia vai da 1h à meia-noite. */
function extremosMedidos(lista, nd, d0 = D0) {
  const medido = { max: vazia(nd), min: vazia(nd), umidade: vazia(nd) };
  const horas = new Uint8Array(nd);
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1) - d0;
    const max = r[1] ?? r[0];
    const min = r[2] ?? r[0];
    if (dia < 0 || dia >= nd || !existe(max) || !existe(min)) continue;
    medido.max[dia] = horas[dia] ? Math.max(medido.max[dia], max) : max;
    medido.min[dia] = horas[dia] ? Math.min(medido.min[dia], min) : min;
    if (existe(r[COL.umidade])) medido.umidade[dia] = Math.min(r[COL.umidade], horas[dia] ? medido.umidade[dia] : Infinity);
    horas[dia]++;
  }
  for (let d = 0; d < nd; d++) if (horas[d] < 20) medido.max[d] = medido.min[d] = medido.umidade[d] = NaN;
  return medido;
}

/** Chuva medida em cada dia, da 1h à meia-noite. */
function chuvaMedida(lista, nd, d0 = D0) {
  const mm = new Float64Array(nd);
  const horas = new Uint8Array(nd);
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1) - d0;
    if (dia < 0 || dia >= nd || !existe(r[COL.chuva])) continue;
    mm[dia] += r[COL.chuva];
    horas[dia]++;
  }
  return mm.map((x, d) => (horas[d] < 20 ? NaN : x));
}

/**
 * Se passou temporal na estação: rajada de 50 km/h, ou a assinatura da frente de rajada, em que a temperatura cai 4 °C numa
 * hora, com o ar a 80% e vento de 30 km/h. De 2007 a 2025, choveu em 84% das vezes em que a assinatura apareceu.
 * A chuva medida não entra: o pluviômetro está parado desde o fim de 2025, e a conta mudaria de um período para outro.
 */
export function temporalMedido(lista, nd) {
  const dias = Array.from({ length: nd }, () => ({ horas: 0, houve: false }));
  let antes = [];
  for (const [hora, r] of lista) {
    const dia = dias[diaDe(hora - 1) - D0];
    const anterior = antes[0] === hora - 1 ? antes[1] : null;
    antes = [hora, r];
    const [temp, umidade, rajada] = [r[COL.temp], r[COL.umidade], r[COL.rajada] * 3.6];
    if (!dia || !existe(temp) || !existe(umidade) || !existe(r[COL.rajada])) continue;
    dia.horas++;
    const vento = Math.max(rajada, (anterior?.[COL.rajada] ?? 0) * 3.6);
    const esfriou = existe(anterior?.[COL.temp]) && anterior[COL.temp] - temp >= 4;
    if (rajada >= 50 || (esfriou && umidade >= 80 && vento >= 30)) dia.houve = true;
  }
  return dias.map(({ horas, houve }) => (horas >= 20 ? houve : null));
}

/** Rajada mais forte de cada dia, em km/h. */
function rajadaMedida(lista, nd) {
  const saida = vazia(nd);
  for (const [hora, r] of lista) {
    const dia = diaDe(hora - 1) - D0;
    if (dia >= 0 && dia < nd && existe(r[COL.rajada])) saida[dia] = Math.max(saida[dia] || 0, r[COL.rajada] * 3.6);
  }
  return saida;
}

/** Quantos modelos preveem chuva, de quantos, os milímetros da mediana ponderada e a chance de chover, em %. */
function resumoDaChuva(mm, { mediana }, chance) {
  const valores = SEM_CONJUNTO.map((m) => mm[m]).filter(existe);
  if (!valores.length) return null;
  const quantos = valores.filter((x) => x >= CHOVE).length;
  return [
    quantos,
    valores.length,
    existe(mediana) ? +mediana.toFixed(1) : null,
    existe(chance) ? Math.round(100 * chance) : null,
  ];
}

/** Anota no livro o que está sendo publicado agora. A primeira previsão do dia fica mesmo se sair tarde. */
function anotar(livro, proximas, hoje) {
  const agora = horaLocal(AGORA_H);
  proximas.forEach((p, k) => {
    for (const [v, limite] of Object.entries(HORA_LIMITE)) {
      if (!p?.[v]) continue;
      const linha = ((livro[v] ??= {})[k] ??= {});
      const dia = iso(hoje + k);
      if (agora < limite || linha[dia] == null) linha[dia] = p[v].v;
    }
  });
}

/** Os dias depois do último da previsão principal, com a chance de chuva que a conta dele daria. */
async function previsaoEstendida({ dias, ultimo, chanceDe, longe, lista, hoje, normal }) {
  if (!normal || !lista.length || !dias.length) return { longe: [], longeChuva: null };
  const d0 = diaDe(lista[0][0]);
  const n = hoje - d0;
  const primeiro = hoje + ANTECEDENCIAS.length;
  const linhas = estender({
    dias: dias.map((p, i) => ({ ...p, chance: chanceDe(longe[i].mm) })),
    primeiro,
    piso: Object.fromEntries(['max', 'min'].map((v) => [v, ultimo?.[v]?.faixa?.map((x) => x - ultimo[v].v)])),
    medido: { ...extremosMedidos(lista, n, d0), chuva: chuvaMedida(lista, n, d0) },
    d0,
    normal,
  });
  const livro = await lerJson(LIVRO_ESTENDIDA, {});
  linhas.forEach(({ dia, max, min, chuva }, i) => {
    for (const [v, x] of Object.entries({ max: max.v, min: min.v, chuva }))
      if (existe(x)) ((livro[v] ??= {})[ANTECEDENCIAS.length + i] ??= {})[dia] = x;
  });
  const porDia = longe.slice(0, linhas.length).map((p) => p.mm);
  const longeChuva = somarChuva({ porDia, primeiro, normal });
  if (longeChuva) (livro.soma ??= {})[iso(hoje)] = longeChuva;
  if (linhas.length) await gravar(LIVRO_ESTENDIDA, `${JSON.stringify(livro, null, 1)}\n`);
  return { longe: linhas, longeChuva };
}

/**
 * @param meses previsões por variável e mês: { temperature_2m: { '2026-12': { d: { modelo: { antecedência: [...] } } } } }
 * @param prox o que cada modelo prevê para hoje e os próximos 7 dias
 * @param longe o mesmo, para os dias da previsão estendida
 * @param normal [máxima, mínima] de cada mês do ano
 * @returns {{previsao: object, combinada: object, alertas: object}} a página Previsão, as séries para o ranking e os alertas passados
 */
export async function previsaoPropria({ meses, lista, hoje, era5, prox, longe = [], rodadas, normal }) {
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

  const era = era5 && { max: [], min: [], chuva: [] };
  if (era5) for (const v of ['max', 'min', 'chuva']) era5.diario.era[v].forEach((x, i) => (era[v][i + era5.diario.d0 - D0] = x));

  const F = resumirPrevisoes(meses, nd);
  const tempo = ANTECEDENCIAS.map((l) =>
    Array.from({ length: nd }, (_, d) => tempoPrevisto((resumo, m) => F[resumo][l][m]?.[d])),
  );
  const comTempo = (p) => ({ ...p, tempo: tempoPrevisto((resumo, m) => p[resumo][m]) });
  const proximos = prox.map(comTempo);
  const chuva = chuvaMedida(lista, nd);
  const real = choveu(chuva, era?.chuva);
  const medido = extremosMedidos(lista, nd);
  // a chuva de cada dia do passado e a de agora, com o peso que cada modelo tinha quando ela foi prevista
  const chuvas = proximos.map((p, k) => {
    const erros = errosNaChuva(F.mm[k], chuva, era?.chuva);
    const doDia = (d) => Object.fromEntries(Object.entries(F.mm[k]).map(([m, serie]) => [m, serie[d]]));
    const antes = Array.from({ length: nd }, (_, d) => ponderar(doDia(d), erros, d - k));
    const calibrada = calibrar(antes, real);
    return { agora: ponderar(p.mm, erros, nd), chanceDe: (mm) => calibrada(ponderar(mm, erros, nd)) };
  });
  const chances = chuvas.map(({ chanceDe }, k) => chanceDe(proximos[k].mm));
  const R = combinar({
    d0: D0,
    nd,
    F,
    tempo,
    est: medido,
    era,
    hoje: nd,
    prox: proximos,
    longe: longe.map(comTempo),
    emitidas,
  });
  if (R.prox.some(Boolean)) {
    // a chance fica anotada para, daqui a uns meses, conferir se 30% quer mesmo dizer 30%
    const paraAnotar = R.prox.map((p, k) => ({ ...p, chuva: existe(chances[k]) ? { v: Math.round(100 * chances[k]) } : null }));
    anotar(livro, paraAnotar, hoje);
    await gravar(LIVRO, `${JSON.stringify(livro, null, 1)}\n`);
  }
  // hoje, com o que a estação já mediu. Fica fora do livro e do ranking, em que os modelos não têm essa vantagem
  const dodia = receitaDoDia({
    curvas: curvasDoDia(meses, nd),
    lista,
    d0: D0,
    medido,
    previsto: { max: R.serie.max[0], min: R.serie.min[0] },
  });
  const corrigida = comMedicoes(dodia, { max: R.prox[0]?.max?.v, min: R.prox[0]?.min?.v });

  // o que já foi publicado para hoje e adiante entra na série
  cadaAnotacao((v, l, d, x) => {
    const serie = R.serie[v][l];
    while (serie.length <= d) serie.push(null);
    serie[d] = x;
  });

  const normalDe = (d) => normal[partes(D0 + d).mes];
  const semConjunto = (valorDe) => Object.fromEntries(SEM_CONJUNTO.map((m) => [m, valorDe(m)]));
  const EM_CADA_MODELO = ['mm', 'umidade', 'rajada'];
  /** O dia u + k como a rodada do dia u previa; antes dela, o que foi medido. */
  const passado = (u, k) => {
    const d = u + k;
    if (k < 0) return { max: medido.max[d], min: medido.min[d], normal: normalDe(d) };
    const modelos = Object.fromEntries(EM_CADA_MODELO.map((resumo) => [resumo, semConjunto((m) => F[resumo][k][m]?.[d])]));
    return { max: R.serie.max[k][d], min: R.serie.min[k][d], ...modelos, normal: normalDe(d) };
  };
  const agora = (k) => {
    if (k < 0) return passado(nd, k);
    const modelos = Object.fromEntries(EM_CADA_MODELO.map((resumo) => [resumo, semConjunto((m) => prox[k]?.[resumo][m])]));
    const { max, min } = R.prox[k] || {};
    const [vMax, vMin] = [max, min].map((x, i) => (k ? x?.v : (corrigida?.[i ? 'min' : 'max']?.v ?? x?.v)));
    // cada modelo sem o viés e com os mesmos ajustes da combinada
    const maximas = Object.values(max?.m || {}).map(([x]) => x + (max.ajuste ?? 0) + vMax - max.v);
    return { max: vMax, min: vMin, maximas, ...modelos, normal: normalDe(nd + k) };
  };

  const acontecido = {
    ...medido,
    forte: choveuForte(chuva, era?.chuva),
    mm: chuva,
    mmEra: era?.chuva,
    temporal: temporalMedido(lista, nd),
    rajada: rajadaMedida(lista, nd),
    normal: normalDe,
  };

  const umaCasa = (mm) => Object.fromEntries(Object.entries(mm).map(([m, x]) => [m, +x.toFixed(1)]));
  const atual = {
    em: AGORA,
    hoje: iso(hoje),
    rodadas,
    velha: RODADA_VELHA,
    avisos: normal ? avisos({ dia: agora, passado, real: acontecido, nd }) : [],
    dodia,
    prox: prox.map((p, k) => ({
      dia: iso(hoje + k),
      max: R.prox[k]?.max || null,
      min: R.prox[k]?.min || null,
      chuva: resumoDaChuva(p.mm, chuvas[k].agora, chances[k]),
      mm: umaCasa(p.mm),
    })),
    longe: [],
  };
  // sem coleta agora, vale a última previsão, com a hora dela
  const temNova = Boolean(atual.prox[1]?.max);
  if (temNova)
    Object.assign(
      atual,
      await previsaoEstendida({
        dias: R.longe,
        ultimo: R.prox.at(-1),
        chanceDe: chuvas.at(-1).chanceDe,
        longe,
        lista,
        hoje,
        normal,
      }),
    );
  if (temNova) await gravar(ULTIMA, `${JSON.stringify(atual)}\n`);
  const publicada = temNova ? atual : await lerJson(ULTIMA, atual);
  if (publicada.hoje === iso(hoje) && publicada.dodia) publicada.dodia.horas = dodia.horas;
  const desde = Object.values(livro.max).flatMap(Object.keys).sort()[0] ?? null;
  const alertas = normal
    ? await alertasPassados({ hoje, d0: D0, nd, passado, real: acontecido, agora: temNova ? atual.avisos : null })
    : null;
  return { previsao: { ...publicada, erro: R.erro, desde }, combinada: { d0: D0, serie: R.serie }, alertas };
}
