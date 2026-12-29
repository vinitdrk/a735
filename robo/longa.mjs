// A série longa da aba Climatologia, de 1940 até hoje.
// Temperatura: ERA5 ajustado à estação até ela existir e, depois, a A735. Chuva: a média dos pluviômetros da região, com a A735 entre
// eles quando ela mediu. O ERA5 erra demais a chuva daqui antes de 1960 (1945 sai com 2,4 vezes o que caiu) e só entra se faltar tudo.
// Os postos são do DAEE, hoje SP Águas: até 1997 pelo arquivo da NOAA e, daí em diante, pelo Banco de Dados Hidrológicos.
// O ERA5 antigo não muda mais: fica guardado por dia em dados/longa/, do modelo de 25 km. O de 9 km dá saltos entre 1950 e 1978.
import { existe, media } from '../site/js/numeros.js';
import { deIso, diaDe, iso, mesDe, partes, primeiroDia } from '../site/js/tempo.js';
import { lerRoni, porTipoDeAno } from './enso.mjs';
import { ondasEntre, porDia } from './episodios.mjs';
import { lerJson } from './util.mjs';

const PASTA = 'dados/longa';
const HORAS_NO_DIA = 20;
const QUANTOS = 10;
/** Normal de referência, a da Organização Meteorológica Mundial. */
const NORMAL = [1991, 2020];
const QUENTE = 35;
/** Até tantos dias do ERA5 no mês, a chuva ainda conta como medida na A735. */
const SEM_CHUVA = 3;
const FRIA = 10;

const umaCasa = (x) => (existe(x) ? +x.toFixed(1) : null);
const duasCasas = (x) => (existe(x) ? +x.toFixed(2) : null);

/* ---------- ajuste do ERA5 à estação ---------- */
/** Posições em que as duas distribuições são comparadas: mais juntas nas pontas, onde estão os recordes. */
const POSICOES = [0.002, 0.005, 0.01, ...Array.from({ length: 49 }, (_, i) => (i + 1) / 50), 0.99, 0.995, 0.998];

function quantis(valores) {
  const v = Float64Array.from(valores).sort();
  return POSICOES.map((p) => {
    const i = p * (v.length - 1);
    const a = Math.floor(i);
    return v[a] + (i - a) * ((v[a + 1] ?? v[a]) - v[a]);
  });
}

/**
 * Mapeia o valor do ERA5 para o da estação na mesma posição da distribuição: o ERA5 esfria de menos nas noites de geada e esquenta
 * de menos nas tardes de 35 °C, e somar a diferença média não corrigiria isso. Fora do que já se viu nos dois, soma a da ponta.
 * @param pares [mês do ano, valor do ERA5, valor da estação]
 * @returns {(mes: number, x: number) => number}
 */
export function mapear(pares) {
  const tabelas = Array.from({ length: 12 }, (_, m) => {
    const perto = pares.filter(([outro]) => [0, 1, 11].includes((outro - m + 12) % 12));
    return [quantis(perto.map(([, era]) => era)), quantis(perto.map(([, , est]) => est))];
  });
  return (mes, x) => {
    const [a, b] = tabelas[mes];
    const fim = a.length - 1;
    if (x <= a[0]) return x + b[0] - a[0];
    if (x >= a[fim]) return x + b[fim] - a[fim];
    let i = 0;
    while (x > a[i + 1]) i++;
    return a[i + 1] === a[i] ? b[i] : b[i] + ((x - a[i]) * (b[i + 1] - b[i])) / (a[i + 1] - a[i]);
  };
}

/* ---------- frentes frias ---------- */
/**
 * Passagem de frente fria, pelo critério usado em reanálises (Rodrigues e outros, 2004; Cavalcanti e Kousky): o vento gira de norte
 * para sul e, no dia do giro ou no seguinte, a temperatura média cai e a pressão sobe. Com 1 °C e 1 hPa saem 16 por ano, com a
 * mesma distribuição pelas estações do ano que as cartas do CPTEC mostram no sul de Minas (17 por ano).
 */
const FRENTE = { cai: 1, sobe: 1, separadas: 3 };

/**
 * @param dias [{ dia, med, p, v }] seguidos; v: vento médio de sul para norte
 * @returns dias em que passou uma frente
 */
export function frentes(dias) {
  const saida = [];
  for (let i = 1; i < dias.length - 1; i++) {
    const [antes, d, depois] = [dias[i - 1], dias[i], dias[i + 1]];
    if (!(antes.v <= 0 && d.v > 0) || d.dia - antes.dia !== 1) continue;
    const cai = antes.med - Math.min(d.med, depois.med);
    const sobe = Math.max(d.p, depois.p) - antes.p;
    if (cai < FRENTE.cai || sobe < FRENTE.sobe || d.dia - (saida.at(-1) ?? -Infinity) < FRENTE.separadas) continue;
    saida.push(d.dia);
  }
  return saida;
}

/** Temperatura média, pressão e vento de sul de cada dia, do ERA5 hora a hora. */
function resumirEra(eras, desde) {
  const dias = new Map();
  for (const { t0, v } of eras)
    v[0].forEach((temp, i) => {
      const dia = diaDe(t0 + i - 1);
      const [p, vento, direcao] = [v[3][i], v[4][i], v[5][i]];
      if (dia < desde || ![temp, p, vento, direcao].every(existe)) return;
      if (!dias.has(dia)) dias.set(dia, { dia, n: 0, med: 0, p: 0, v: 0 });
      const D = dias.get(dia);
      D.n++;
      D.med += temp;
      D.p += p;
      D.v -= vento * Math.cos((direcao * Math.PI) / 180);
    });
  return [...dias.values()]
    .filter((D) => D.n >= HORAS_NO_DIA)
    .map(({ dia, n, med, p, v }) => ({ dia, med: med / n, p: p / n, v: v / n }));
}

/* ---------- tendência ---------- */
/**
 * Para a temperatura, a reta dos últimos 40 anos. Refeita como se fosse cada ano de 1991 a 2020, ela errou a média dos 10 anos
 * seguintes por 0,13 °C, contra 0,44 da média dos últimos 15 anos e 0,67 da dos últimos 30. A 15 anos de distância, refeita de
 * 1985 em diante, errou 0,24 °C na média, quase sempre para menos, e 0,40 na máxima e na mínima.
 */
const ANOS_DA_RETA = 40;
/** Para a chuva a reta erra mais que a média: valem os últimos 15 anos, como na previsão climática da NOAA. */
const ANOS_DA_MEDIA = 15;
/** Até onde vai a projeção, e o ano que a página compara com 1940. */
const FUTURO = 2040;
/** 80% de uma normal ficam a até tantos desvios do meio: a faixa em que devem cair 8 de cada 10 anos. */
const OITO_EM_DEZ = 1.28;

/** Reta por mínimos quadrados. O erro desconta a memória de um ano para o outro, que faz a amostra valer menos. */
export function reta(anos, valores) {
  const n = anos.length;
  const [mx, my] = [media(anos), media(valores)];
  const sxx = anos.reduce((s, x) => s + (x - mx) ** 2, 0);
  const b = anos.reduce((s, x, i) => s + (x - mx) * (valores[i] - my), 0) / sxx;
  const em = (x) => my + b * (x - mx);
  const r = valores.map((y, i) => y - em(anos[i]));
  const q = r.reduce((s, x) => s + x * x, 0);
  const memoria = Math.max(0, r.slice(1).reduce((s, x, i) => s + x * r[i], 0) / q);
  const vale = Math.max(4, (n * (1 - memoria)) / (1 + memoria));
  const dp = Math.sqrt(q / (vale - 2) / (n / vale));
  return { b, em, dp: Math.sqrt(q / (n - 2)), erro: 1.96 * Math.sqrt((dp * dp * (n / vale)) / sxx), sxx, mx, vale };
}

function tendencia(serie, porReta) {
  const inteiros = serie.filter(([, x]) => existe(x));
  const [anos, valores] = [inteiros.map(([a]) => a), inteiros.map(([, x]) => x)];
  const ultimo = anos.at(-1);
  const recentes = reta(anos.slice(-ANOS_DA_RETA), valores.slice(-ANOS_DA_RETA));
  const longa = reta(anos, valores);
  const base = {
    desde: anos.at(-ANOS_DA_RETA),
    ate: ultimo,
    porDecada: duasCasas(recentes.b * 10),
    erro: duasCasas(recentes.erro * 10),
    porDecadaLonga: duasCasas(longa.b * 10),
    erroLonga: duasCasas(longa.erro * 10),
  };
  if (porReta) {
    const folga = (x) => OITO_EM_DEZ * recentes.dp * Math.sqrt(1 + 1 / recentes.vale + (x - recentes.mx) ** 2 / recentes.sxx);
    const futuro = Array.from({ length: FUTURO - ultimo }, (_, i) => ultimo + 1 + i);
    return {
      ...base,
      linha: [duasCasas(recentes.em(base.desde)), duasCasas(recentes.em(ultimo))],
      futuro: futuro.map((x) => [x, ...[0, -1, 1].map((lado) => duasCasas(recentes.em(x) + lado * folga(x)))]),
    };
  }
  const ultimos = valores.slice(-ANOS_DA_MEDIA);
  const m = media(ultimos);
  const dp = Math.sqrt(ultimos.reduce((s, x) => s + (x - m) ** 2, 0) / (ultimos.length - 1));
  const folga = OITO_EM_DEZ * dp * Math.sqrt(1 + 1 / ultimos.length);
  return {
    ...base,
    media: { desde: anos.at(-ANOS_DA_MEDIA), valor: Math.round(m) },
    futuro: Array.from({ length: FUTURO - ultimo }, (_, i) => [ultimo + 1 + i, ...[m, m - folga, m + folga].map(Math.round)]),
  };
}

/* ---------- tudo junto ---------- */
/**
 * @param lista medições em ordem
 * @param extras dias completados com o ERA5 ajustado: Map(dia → [máxima, mínima, chuva])
 * @param eras ERA5 por ano, hora a hora, desde 2007
 * @param completa { normal, meses } da estação completada
 * @param hoje dia de hoje, que ainda não acabou
 * @returns null se faltam os arquivos antigos
 */
export async function serieLonga({ lista, extras, eras, completa, hoje }) {
  const antigo = await lerJson(`${PASTA}/era5-1940-2019.json`, null);
  const postos = await lerJson(`${PASTA}/pluviometros-1940-1997.json`, null);
  const recentes = await lerJson(`${PASTA}/pluviometros-1998-2026.json`, null);
  if (!antigo || !postos || !recentes || !completa || !eras?.length) return null;
  const primeiro = deIso(antigo.desde);
  const [eMax, eMin, eMed, eMm, eP, eV] = antigo.v;
  const daEstacao = primeiroDia(Object.keys(completa.meses)[0]); // primeiro mês da A735 completada
  const medidos = porDia(lista);
  const doMes = (dia) => partes(dia).mes;

  // 1. temperatura de cada dia
  const pares = { max: [], min: [] };
  for (let d = daEstacao; d < primeiro + eMax.length; d++) {
    const D = medidos.get(d);
    if (!(D?.horas >= HORAS_NO_DIA)) continue;
    pares.max.push([doMes(d), eMax[d - primeiro], D.max]);
    pares.min.push([doMes(d), eMin[d - primeiro], D.min]);
  }
  const ajustar = { max: mapear(pares.max), min: mapear(pares.min) };
  const guardada = new Map();
  const temperatura = (d) => {
    if (d >= hoje) return null;
    if (d >= daEstacao) {
      const D = medidos.get(d);
      if (D?.horas >= HORAS_NO_DIA) return { max: D.max, min: D.min, doEra: 0 };
      const [max, min] = extras?.get(d) || [];
      return existe(max) && existe(min) ? { max, min, doEra: 1 } : null;
    }
    if (!guardada.has(d)) {
      const [i, m] = [d - primeiro, doMes(d)];
      guardada.set(d, { max: umaCasa(ajustar.max(m, eMax[i])), min: umaCasa(ajustar.min(m, eMin[i])), doEra: 1 });
    }
    return guardada.get(d);
  };

  /** Chuva do mês na média dos pluviômetros: [mm, quantos]. A medida da própria A735 entra como mais um. */
  const daRegiao = (mes, daA735) => {
    const [mm, n] = postos.meses[mes] ?? recentes.meses[mes] ?? [0, 0];
    if (!existe(daA735)) return n ? [mm, n] : null;
    return [(mm * n + daA735) / (n + 1), n + 1];
  };

  // 2. meses: [máxima média, mínima média, chuva, fonte da chuva, dias do ERA5 na temperatura, quantos pluviômetros]
  const meses = {};
  const mesAtual = mesDe(hoje);
  for (let d = primeiro; d < daEstacao; d++) {
    const M = (meses[mesDe(d)] ??= { max: 0, min: 0, mm: 0, n: 0 });
    const { max, min } = temperatura(d);
    M.max += max;
    M.min += min;
    M.mm += eMm[d - primeiro];
    M.n++;
  }
  for (const [mes, M] of Object.entries(meses)) {
    const [mm, quantos] = daRegiao(mes) ?? [M.mm, 0];
    meses[mes] = [M.max / M.n, M.min / M.n, mm, quantos ? 'postos' : 'era5', M.n, quantos];
  }
  for (const [mes, [max, min, daA735, dias, era, eraChuva]] of Object.entries(completa.meses)) {
    if (mes >= mesAtual || dias < 25) continue;
    const [mm, quantos] = daRegiao(mes, eraChuva <= SEM_CHUVA ? daA735 : null) ?? [daA735, 0];
    meses[mes] = [max, min, mm, quantos ? 'postos' : 'era5', era, quantos];
  }

  // 3. anos: a média dos desvios de cada mês, para um ano pela metade ainda poder ser comparado
  const anoDe = (mes) => +mes.slice(0, 4);
  const normal = Array.from({ length: 12 }, (_, m) => {
    const doPeriodo = Object.entries(meses).filter(
      ([mes]) => +mes.slice(5) === m + 1 && anoDe(mes) >= NORMAL[0] && anoDe(mes) <= NORMAL[1],
    );
    return [0, 1, 2].map((k) => media(doPeriodo.map(([, M]) => M[k]).filter(existe)));
  });
  const normalAnual = [media(normal.map((n) => n[0])), media(normal.map((n) => n[1])), normal.reduce((s, n) => s + n[2], 0)];
  const vazio = () => ({ quentes: 0, frias: 0, calor: 0, frio: 0, frentes: 0 });
  const conta = {};
  const ultimo = hoje - 1;
  const normalDe = (d) => completa.normal[doMes(d)];
  for (let d = primeiro; d <= ultimo; d++) {
    const t = temperatura(d);
    const C = (conta[partes(d).ano] ??= vazio());
    if (t?.max >= QUENTE) C.quentes++;
    if (t && t.min <= FRIA) C.frias++;
  }
  const { calor, frio } = ondasEntre({ temperatura, normalDe, primeiro, ultimo });
  for (const [nome, ondas] of Object.entries({ calor, frio }))
    for (const o of ondas) for (let d = deIso(o.de); d <= deIso(o.ate); d++) conta[partes(d).ano][nome]++;

  const antigos = eMed.slice(0, daEstacao - primeiro).map((med, i) => ({ dia: primeiro + i, med, p: eP[i], v: eV[i] }));
  const frentesDe = frentes([...antigos, ...resumirEra(eras, daEstacao)]);
  for (const d of frentesDe) conta[partes(d).ano].frentes++;

  const anos = {};
  for (let ano = partes(primeiro).ano; ano <= partes(hoje).ano; ano++) {
    const doAno = Array.from({ length: 12 }, (_, m) => meses[`${ano}-${String(m + 1).padStart(2, '0')}`]);
    const desvio = (k) => media(doAno.flatMap((M, m) => (existe(M?.[k]) ? M[k] - normal[m][k] : [])));
    const inteiro = doAno.every(Boolean);
    const [max, min] = [desvio(0), desvio(1)];
    if (!existe(max)) continue;
    const comChuva = doAno.every((M) => existe(M?.[2]));
    // o ano é de quem mediu a maior parte dele: de 2020 a 2024 a estação ficou meses sem transmitir
    const doEra = doAno.reduce((s, M) => s + (M?.[4] ?? 0), 0);
    const comPostos = doAno.filter((M) => M?.[5]);
    anos[ano] = {
      max: duasCasas(max),
      min: duasCasas(min),
      med: duasCasas((max + min) / 2),
      mm: comChuva ? Math.round(doAno.reduce((s, M) => s + M[2], 0)) : null,
      fonte: doEra > (365 * doAno.filter(Boolean).length) / 24 ? 'era5' : 'a735',
      fonteChuva: comPostos.length > 6 ? 'postos' : 'era5',
      pluviometros: comPostos.length ? Math.round(media(comPostos.map((M) => M[5]))) : 0,
      ...(ano >= partes(daEstacao).ano && { doEra }),
      ...conta[ano],
      ...(!inteiro && { parcial: doAno.filter(Boolean).length }),
    };
  }

  const inteiros = Object.entries(anos).filter(([, A]) => !A.parcial);
  const serie = (v) => inteiros.map(([ano, A]) => [+ano, A[v]]);
  const tendencias = {
    med: tendencia(serie('med'), true),
    max: tendencia(serie('max'), true),
    min: tendencia(serie('min'), true),
    mm: tendencia(serie('mm'), false),
  };
  const roni = await lerRoni();
  return {
    de: partes(primeiro).ano,
    normal: normalAnual.map((x, i) => (i < 2 ? umaCasa(x) : Math.round(x))),
    anos,
    tendencia: tendencias,
    seculo: await seculo({ inteiros, tendencias, temperatura, ultimo }),
    enso: roni && porTipoDeAno({ meses, normal, roni }),
    frentes: frentesPorMes(frentesDe),
    postos: recentes.postos.map(([, nome, km, de, ate]) => [nome, km, de, ate]),
    listas: listas({ temperatura, normalDe, primeiro, ultimo, calor, frio, frentesDe, meses, inteiros, postos }),
  };
}

/* ---------- 1940 e 2040 ---------- */
/** Um ano sozinho varia meio grau para cada lado: cada ponta é a média de 10 anos. */
const DECADA = 10;
/** Anos recentes deslocados para contar os dias quentes e as madrugadas frias do futuro. */
const ANOS_DESLOCADOS = 15;

/**
 * Os anos 1940, os últimos 10 e 2040. Os dias acima ou abaixo de um limite em 2040 saem dos últimos 15 anos, dia a dia, somando o
 * que falta para chegar à projeção. Refeito no passado, isso contou 10 dias quentes a menos do que houve, porque o calor acelerou.
 */
async function seculo({ inteiros, tendencias, temperatura, ultimo }) {
  const ultimoAno = +inteiros.at(-1)[0];
  const mediaDe = (v, de, ate) =>
    media(
      inteiros
        .filter(([ano]) => +ano >= de && +ano <= ate)
        .map(([, A]) => A[v])
        .filter(existe),
    );
  const [antes, agora] = [+inteiros[0][0], ultimoAno - DECADA + 1];
  const linha = (v, futuro) => [mediaDe(v, antes, antes + DECADA - 1), mediaDe(v, agora, ultimoAno), ...futuro];
  const projetado = (v) => tendencias[v].futuro.at(-1).slice(1);

  const dias = [];
  for (let d = primeiroDia(`${ultimoAno - ANOS_DESLOCADOS + 1}-01`); d <= ultimo && partes(d).ano <= ultimoAno; d++) {
    const t = temperatura(d);
    if (t) dias.push(t);
  }
  const contar = (v, vale) => {
    const recente = mediaDe(v, ultimoAno - ANOS_DESLOCADOS + 1, ultimoAno);
    return projetado(v).map((x) => (365.25 * dias.filter((t) => vale(t[v] + x - recente)).length) / dias.length);
  };
  const quentes = contar('max', (x) => x >= QUENTE);
  const frias = contar('min', (x) => x <= FRIA);
  const inteiro = (lista) => lista.map((x) => Math.round(x));
  const clima = await lerJson(`${PASTA}/modelos-de-clima.json`, null);
  return {
    anos: [antes, antes + DECADA - 1, agora, ultimoAno, FUTURO],
    primeiro: inteiros[0][1].med,
    med: linha('med', projetado('med')).map(duasCasas),
    max: linha('max', projetado('max')).map(duasCasas),
    min: linha('min', projetado('min')).map(duasCasas),
    mm: inteiro(linha('mm', projetado('mm'))),
    quentes: inteiro(linha('quentes', quentes)),
    frias: inteiro(linha('frias', [frias[0], frias[2], frias[1]])),
    clima: clima?.modelos.map(([, med, max, min]) => [med, max, min]),
  };
}

/** Frentes por mês do ano, na média dos anos inteiros desde 1961: antes disso o ERA5 tem poucas medições daqui. */
function frentesPorMes(dias) {
  const [de, ate] = [1961, partes(dias.at(-1)).ano - 1];
  const porMes = Array(12).fill(0);
  for (const d of dias) {
    const { ano, mes } = partes(d);
    if (ano >= de && ano <= ate) porMes[mes]++;
  }
  return { de, ate, porMes: porMes.map((n) => duasCasas(n / (ate - de + 1))) };
}

function listas({ temperatura, normalDe, primeiro, ultimo, calor, frio, frentesDe, meses, inteiros, postos }) {
  const maisLongas = (lista) =>
    [...lista].sort((a, b) => b.dias - a.dias || Math.abs(b.desvio) - Math.abs(a.desvio)).slice(0, QUANTOS);
  const todos = [];
  for (let d = primeiro; d <= ultimo; d++) {
    const t = temperatura(d);
    if (t) todos.push([d, t]);
  }
  const topo = (qual, sinal) =>
    [...todos]
      .sort(([a, A], [b, B]) => sinal * (B[qual] - A[qual]) || a - b)
      .slice(0, QUANTOS)
      .map(([d, t]) => ({
        dia: iso(d),
        valor: umaCasa(t[qual]),
        desvio: umaCasa(t[qual] - normalDe(d)[qual === 'max' ? 0 : 1]),
        doEra: t.doEra,
      }));
  // a força da frente: quanto a máxima caiu da véspera ao dia mais frio dos dois seguintes
  const fortes = frentesDe
    .flatMap((d) => {
      const [antes, ...depois] = [d - 1, d, d + 1, d + 2].map(temperatura);
      if (!antes || !depois.every(Boolean)) return [];
      const maxima = Math.min(...depois.map((t) => t.max));
      return {
        dia: iso(d),
        valor: umaCasa(antes.max - maxima),
        max: umaCasa(maxima),
        min: umaCasa(Math.min(...depois.map((t) => t.min))),
        doEra: antes.doEra,
      };
    })
    .sort((a, b) => b.valor - a.valor)
    .slice(0, QUANTOS);
  const comChuva = Object.entries(meses).filter(([, M]) => existe(M[2]));
  const anosComChuva = inteiros.filter(([, A]) => existe(A.mm)).map(([ano, A]) => ({ ano, valor: A.mm, fonte: A.fonteChuva }));
  return {
    calor: maisLongas(calor),
    frio: maisLongas(frio),
    quentes: topo('max', 1),
    frias: topo('min', -1),
    frentes: fortes,
    meses: comChuva
      .sort(([, a], [, b]) => b[2] - a[2])
      .slice(0, QUANTOS)
      .map(([mes, M]) => ({ mes, valor: Math.round(M[2]), fonte: M[3] })),
    chuvosos: [...anosComChuva].sort((a, b) => b.valor - a.valor).slice(0, QUANTOS),
    secos: [...anosComChuva].sort((a, b) => a.valor - b.valor).slice(0, QUANTOS),
    chuva: postos.dias.slice(0, QUANTOS),
  };
}
