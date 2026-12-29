// Alertas da aba Previsão: o que os modelos, juntos, indicam de fora do comum nos próximos dias. No código, "aviso" é qualquer
// alerta; na página, Aviso é o nome do nível 1.
// Cada regra é a mesma para hoje e para o passado. Assim o aviso sai com a frequência com que ela já se confirmou na A735.
import { ANTECEDENCIAS } from '../site/js/config.js';
import { diferenca, existe } from '../site/js/numeros.js';

/**
 * Onda de calor pela definição de Huth e outros (2000): começa e termina em dia QUENTE, nenhum dia fica abaixo da TREGUA e a
 * média do período é QUENTE. Assim, um ou dois dias menos quentes no meio não zeram a conta. Os valores são graus acima do normal
 * do mês. Os 5 °C do INMET são o percentil 97,5 da A735, e 2,6 °C, o 81, os mesmos percentis da definição.
 */
export const QUENTE = 5;
export const TREGUA = 2.6;
/**
 * Depois do último dia QUENTE de uma onda, o alerta não some: desce de nível até a máxima ficar abaixo da TREGUA. É laranja a partir
 * de QUASE, a 1 °C do limite, que é o quanto a previsão costuma errar, e amarelo no resto.
 */
const QUASE = 4;
/**
 * Dias de onda, com pelo menos 3 deles quentes, que garantem cada cor, como nos avisos do INMET: de 3 a 5, laranja; mais de 5,
 * vermelho. Em 15 anos medidos na A735, houve 20 episódios de 3 dias ou mais, e 5 passaram de 5.
 */
const DURACAO = { laranja: 3, vermelho: 6 };
/** Até quantos dias antes de hoje procurar o começo da onda. */
const PASSADO_DA_ONDA = 60;
/** Com menos avisos no passado que isto, não dá para dizer com que frequência eles se confirmam. */
const MIN_AVISOS = 10;

export const mediana = (lista) => {
  const a = [...lista].sort((x, y) => x - y);
  const meio = a.length >> 1;
  return a.length % 2 ? a[meio] : (a[meio - 1] + a[meio]) / 2;
};

/** Quando pelo menos esta fração dos modelos passa do limite, é aviso. atinge: o valor a que essa fração chega. */
const consenso = (valores, limite, fracao, minimo) => {
  const v = Object.values(valores || {})
    .filter(existe)
    .sort((a, b) => b - a);
  if (v.length < minimo) return null;
  const quantos = v.filter((x) => x >= limite).length;
  const atinge = v[Math.ceil(v.length * fracao) - 1];
  return { sim: atinge >= limite, quantos, total: v.length, valor: v[0], forca: quantos / v.length, atinge };
};

/** 1 Aviso, amarelo; 2 Alerta, laranja; 3 Alerta grave, vermelho; 4 Alerta extremo, roxo: quantos dos limites, do mais brando ao mais grave, o valor alcança. */
const nivel = (valor, limites) => Math.max(1, limites.filter((limite) => valor >= limite).length);

const mudou = (dia, k) => {
  const [a, b] = [dia(k)?.max, dia(k - 2)?.max];
  return existe(a) && existe(b) ? diferenca(a, b) : null;
};

/**
 * preve(dia, k): o que os modelos indicam para o dia k da rodada; dia(k) dá o dia previsto ou, antes de hoje, o medido.
 *   Devolve null quando não dá para saber, ou { sim, forca, valor, quantos, total }.
 * houve(real, d): se aconteceu mesmo no dia d, ou null.
 * nivel(p): a cor do aviso, de 1 a 4. Os limites vêm da raridade: das medições da A735 desde 2007 e das previsões guardadas desde
 *   2024, em que só 4 dias chegariam ao roxo. Na chuva e na rajada são menores que os do INMET, porque os modelos achatam os picos.
 */
/** Milímetros num dia a que um terço dos modelos precisa chegar, em cada nível. */
const CHUVA = [20, 30, 50, 80];

export const REGRAS = {
  calor: {
    preve(dia, k) {
      const { max, normal } = dia(k) || {};
      if (!existe(max) || !normal) return null;
      const forca = diferenca(max, normal[0]);
      return { sim: forca >= QUENTE, valor: max, forca };
    },
    houve: ({ max, normal }, d) => (existe(max[d]) ? diferenca(max[d], normal(d)[0]) >= QUENTE : null),
    nivel: ({ forca }) => nivel(forca, [5, 6, 7, 8]),
  },
  frio: {
    preve(dia, k) {
      const { max, min, normal } = dia(k) || {};
      if (!existe(max) || !existe(min) || !normal) return null;
      const falta = Math.max(diferenca(normal[1], min) - 5, diferenca(normal[0], max) - 6);
      return { sim: falta >= 0, valor: min, forca: falta };
    },
    houve: ({ max, min, normal }, d) =>
      existe(max[d]) && existe(min[d]) ? diferenca(normal(d)[1], min[d]) >= 5 || diferenca(normal(d)[0], max[d]) >= 6 : null,
    // graus além do limite do aviso
    nivel: ({ forca }) => nivel(forca, [0, 3, 5, 8]),
  },
  // Na relva faz em média 4 °C menos que no abrigo (ESALQ): com 4 °C na estação já pode gelar. Nas noites de geada a previsão
  // sai 1 a 2 °C quente demais, por isso avisa a partir de 5 °C.
  geada: {
    preve(dia, k) {
      const { min } = dia(k) || {};
      return existe(min) ? { sim: min <= 5, valor: min, forca: -min } : null;
    },
    houve: ({ min }, d) => (existe(min[d]) ? min[d] <= 4 : null),
    nivel: ({ valor }) => nivel(-valor, [-5, -3, -2, -1]),
  },
  queda: {
    preve(dia, k) {
      const x = mudou(dia, k);
      return x === null ? null : { sim: x <= -6, valor: x, forca: -x };
    },
    houve: ({ max }, d) => (existe(max[d]) && existe(max[d - 2]) ? diferenca(max[d], max[d - 2]) <= -6 : null),
    // mudar de temperatura não é perigo por si: quando é, sai também o aviso de frio, de geada ou de calor
    nivel: ({ forca }) => nivel(forca, [6, 10]),
  },
  subida: {
    preve(dia, k) {
      const x = mudou(dia, k);
      return x === null ? null : { sim: x >= 5, valor: x, forca: x };
    },
    houve: ({ max }, d) => (existe(max[d]) && existe(max[d - 2]) ? diferenca(max[d], max[d - 2]) >= 5 : null),
    nivel: ({ forca }) => nivel(forca, [5, 10]),
  },
  chuva: {
    preve: (dia, k) => consenso(dia(k)?.mm, CHUVA[0], 1 / 3, 4),
    houve: ({ forte }, d) => forte[d] ?? null,
    nivel: ({ atinge }) => nivel(atinge, CHUVA),
  },
  // O CAPE não entra: ficou alto em um terço dos dias, e juntá-lo à chuva e à rajada não fez acertar mais.
  temporal: {
    preve(dia, k) {
      const rajada = Object.values(dia(k)?.rajada || {}).filter(existe);
      const chove = consenso(dia(k)?.mm, 1, 0.5, 4);
      if (rajada.length < 3 || !chove) return null;
      const valor = mediana(rajada);
      const quantos = rajada.filter((x) => x >= 40).length;
      return { sim: chove.sim && valor >= 40, valor, forca: valor, quantos, total: rajada.length };
    },
    houve: ({ temporal }, d) => temporal[d] ?? null,
    nivel: ({ valor }) => nivel(valor, [40, 50, 60, 75]),
  },
  seco: {
    preve(dia, k) {
      const v = Object.values(dia(k)?.umidade || {}).filter(existe);
      if (v.length < 4) return null;
      const valor = mediana(v);
      return { sim: valor <= 20, valor, forca: -valor };
    },
    houve: ({ umidade }, d) => (existe(umidade[d]) ? umidade[d] <= 20 : null),
    nivel: ({ valor }) => nivel(-valor, [-20, -15, -12, -9]),
  },
};

/* ---------- chuva somada em vários dias ---------- */
/** Milímetros somados a que um terço dos modelos precisa chegar, em cada nível, e em até quantos dias. */
const SOMA = [50, 80, 120, 160];
const DIAS_DA_SOMA = 5;
/** Dia da ponta que não traz pelo menos isto fica fora do período. */
const PONTA = 5;
/** Soma que confirma o aviso. Em 5 dias, 40 mm no ERA5 são tão comuns quanto 50 mm no pluviômetro da A735 (9% das vezes). */
export const SOMOU = 50;
export const SOMOU_NO_ERA = 40;

/** Quanto cada modelo soma do dia i ao j. Só entram os que têm todos os dias. */
function somas(mm, i, j) {
  const dias = mm.slice(i, j + 1);
  const modelos = Object.keys(dias[0] || {}).filter((m) => dias.every((d) => existe(d?.[m])));
  return modelos.map((m) => dias.reduce((s, d) => s + d[m], 0));
}

/**
 * O período de 2 a 5 dias mais chuvoso da rodada, com ou sem dia seco no meio, ou null se a soma não chega ao amarelo.
 * @param mm mm[k]: a chuva do dia k em cada modelo
 */
export function chuvaSomada(mm) {
  const atinge = (i, j) => {
    const v = somas(mm, i, j);
    return v.length < 4 ? 0 : v.sort((a, b) => b - a)[Math.ceil(v.length / 3) - 1];
  };
  let melhor = null;
  for (let j = 1; j < mm.length; j++) {
    const i = Math.max(0, j - DIAS_DA_SOMA + 1);
    const total = atinge(i, j);
    if (total >= SOMA[0] && total > (melhor?.total ?? 0)) melhor = { de: i, ate: j, total };
  }
  if (!melhor) return null;
  let { de, ate } = melhor;
  while (de < ate && melhor.total - atinge(de + 1, ate) < PONTA) de++;
  while (de < ate && melhor.total - atinge(de, ate - 1) < PONTA) ate--;
  if (de === ate) return null; // é chuva de um dia só, que já tem o aviso dela
  const total = atinge(de, ate);
  if (total < SOMA[0]) return null;
  const grau = nivel(total, SOMA);
  const v = somas(mm, de, ate);
  const doDia = (k) => atinge(k, k);
  const dias = Array.from({ length: ate - de + 1 }, (_, i) => de + i);
  const pico = dias.reduce((a, k) => (doDia(k) > doDia(a) ? k : a));
  const limite = SOMA[grau - 1];
  return { de, ate, pico, valor: total, nivel: grau, limite, quantos: v.filter((x) => x >= limite).length, total: v.length };
}

/** % dos períodos avisados no passado em que caiu mesmo a soma do amarelo, em passos de 10. */
function acertoDaSoma(passado, { mm, mmEra }, nd) {
  let avisados = 0;
  let certos = 0;
  for (let u = 1; u + ANTECEDENCIAS.length <= nd; u++) {
    const p = chuvaSomada(ANTECEDENCIAS.map((k) => passado(u, k).mm));
    if (!p) continue;
    const soma = (serie) => {
      let s = 0;
      for (let d = u + p.de; d <= u + p.ate; d++) s += serie?.[d] ?? NaN;
      return s;
    };
    const [estacao, era] = [soma(mm), soma(mmEra)];
    if (!existe(estacao) && !existe(era)) continue;
    avisados++;
    if (existe(estacao) ? estacao >= SOMOU : era >= SOMOU_NO_ERA) certos++;
  }
  return emPassos(avisados, certos);
}

/** Quantas vezes cada regra avisou no passado, em cada antecedência, e em quantas aconteceu: [avisos, confirmados]. */
export function conferir(regra, passado, real, nd) {
  return ANTECEDENCIAS.map((l) => {
    let avisos = 0;
    let certos = 0;
    for (let d = l + 2; d < nd; d++) {
      const p = regra.preve((k) => passado(d - l, k), l);
      if (!p?.sim) continue;
      const r = regra.houve(real, d);
      if (r === null) continue;
      avisos++;
      if (r) certos++;
    }
    return [avisos, certos];
  });
}

/** Porcentagem de avisos confirmados, em passos de 10, juntando as antecedências vizinhas. */
function confirmados(placar, k) {
  let avisos = 0;
  let certos = 0;
  for (const [a, c] of placar.slice(Math.max(0, k - 1), k + 2)) {
    avisos += a;
    certos += c;
  }
  return emPassos(avisos, certos);
}

const emPassos = (avisos, certos) =>
  avisos >= MIN_AVISOS ? Math.min(90, Math.max(10, Math.round((10 * certos) / avisos) * 10)) : null;

/**
 * @param dia dia(k) da rodada atual
 * @param passado passado(u, k): o dia u + k como a rodada do dia u previa; com k negativo, o medido
 * @param real { max, min, umidade, forte, temporal, mm, mmEra, normal(d) } medidos, por dia
 * @param medir falso para não calcular o acerto, que é a parte demorada
 * @returns [{ tipo, de, ate, pico, valor, nivel, quantos?, total?, limite?, acerto, comum, dias?, jaFaz?, depois? }], com os dias
 *   contados a partir de hoje. dias: duração da onda de calor, contando os jaFaz dias que ela já tinha antes de hoje; depois: são os
 *   dias quentes que sobram no fim dela; acerto: % dos avisos assim que se confirmaram; comum: % de todos os dias em que isso acontece
 */
export function avisos({ dia, passado, real, nd, medir = true }) {
  const saida = [];
  const ondas = ondasDeCalor(dia, real, nd, passado);
  const contar = (regra, pico) => {
    if (!medir) return { acerto: null, comum: null };
    return { acerto: confirmados(conferir(regra, passado, real, nd), pico), comum: frequencia(regra, real, nd) };
  };
  for (const [tipo, regra] of Object.entries(REGRAS)) {
    const daOnda = (k) => (tipo === 'calor' ? ondas.find((o) => k >= o.inicio && k <= o.ate) : undefined);
    const grupos = [];
    for (const k of ANTECEDENCIAS) {
      const p = regra.preve(dia, k);
      // o dia de trégua no meio da onda faz parte dela
      if (!p || !(p.sim || daOnda(k))) continue;
      p.nivel = regra.nivel(p);
      const ultimo = grupos.at(-1);
      if (ultimo?.ate === k - 1 && daOnda(k) === daOnda(k - 1)) {
        ultimo.ate = k;
        if ((p.nivel - ultimo.p.nivel || p.forca - ultimo.p.forca) > 0) Object.assign(ultimo, { p, pico: k });
      } else grupos.push({ de: k, ate: k, pico: k, p });
    }
    for (const { de, ate, pico, p } of grupos) {
      const aviso = { tipo, de, ate, pico, valor: +p.valor.toFixed(1), nivel: p.nivel, ...contar(regra, pico) };
      if (p.total) Object.assign(aviso, { quantos: p.quantos, total: p.total });
      if (tipo === 'chuva') {
        aviso.limite = CHUVA[p.nivel - 1];
        aviso.quantos = Object.values(dia(pico).mm).filter((x) => x >= aviso.limite).length;
      }
      if (tipo === 'calor') {
        Object.assign(aviso, quantosPassam(dia(pico)));
        const { inicio, dias, fortes } = daOnda(pico);
        aviso.dias = fortes >= DURACAO.laranja ? dias : fortes;
        aviso.jaFaz = Math.max(0, -inicio);
        const pelaDuracao = aviso.dias >= DURACAO.vermelho ? 3 : aviso.dias >= DURACAO.laranja ? 2 : 1;
        aviso.nivel = Math.max(pelaDuracao, aviso.nivel);
      }
      saida.push(aviso);
    }
  }
  saida.push(...fimDasOndas(ondas, saida, dia, contar));
  const somada = chuvaSomada(ANTECEDENCIAS.map((k) => dia(k)?.mm));
  if (somada) {
    // um aviso só: o do período absorve os dias de chuva forte que encostam nele, e fica com a cor mais grave
    const dentro = saida.filter((a) => a.tipo === 'chuva' && a.ate >= somada.de - 1 && a.de <= somada.ate + 1);
    for (const a of dentro) saida.splice(saida.indexOf(a), 1);
    const { valor, ...resto } = somada;
    const pior = dentro.sort((a, b) => b.nivel - a.nivel)[0];
    saida.push({
      tipo: 'acumulado',
      ...resto,
      valor: +valor.toFixed(1),
      nivel: Math.max(somada.nivel, pior?.nivel ?? 1),
      ...(pior && { pico: pior.pico, numDia: { quantos: pior.quantos, total: pior.total, limite: pior.limite } }),
      acerto: medir ? acertoDaSoma(passado, real, nd) : null,
      comum: null,
    });
  }
  // a volta do calor já está dita no aviso de calor
  const temCalor = (k) => saida.some((a) => a.tipo === 'calor' && k >= a.de && k <= a.ate);
  return saida.filter((a) => a.tipo !== 'subida' || !temCalor(a.pico)).sort((a, b) => b.nivel - a.nivel || a.de - b.de);
}

/** Quantos modelos, sem o viés, põem a máxima do dia em QUENTE. */
const quantosPassam = ({ maximas = [], normal }) => ({
  quantos: maximas.filter((x) => diferenca(x, normal[0]) >= QUENTE).length,
  total: maximas.length,
});

/** Os dias quentes que sobram no fim de cada onda, um aviso por cor. Confirma quando o dia não fica abaixo da TREGUA. */
function fimDasOndas(ondas, saida, dia, contar) {
  const lista = [];
  for (const onda of ondas) {
    if (onda.fortes < DURACAO.laranja) continue;
    const onde = saida.find((a) => a.tipo === 'calor' && a.ate === onda.ate);
    let teto = onde ? onde.nivel - 1 : 2;
    for (let k = Math.max(0, onda.ate + 1); k <= onda.cauda; k++) {
      if (ondas.some((o) => o.inicio > onda.ate && k >= o.inicio)) break; // já é a próxima
      const { max, normal } = dia(k);
      const forca = diferenca(max, normal[0]);
      teto = Math.min(teto, forca >= QUASE ? 2 : 1);
      const ultimo = lista.at(-1);
      if (ultimo?.ate === k - 1 && ultimo.nivel === teto) {
        ultimo.ate = k;
        if (forca > ultimo.forca) Object.assign(ultimo, { pico: k, valor: max, forca });
      } else lista.push({ de: k, ate: k, pico: k, valor: max, forca, nivel: teto });
    }
  }
  return lista.map(({ forca, ...a }) => {
    const [menor, maior] = a.nivel === 2 ? [QUASE, QUENTE] : [TREGUA, QUASE];
    const regra = {
      preve(quando, k) {
        const { max, normal } = quando(k) || {};
        const x = existe(max) && normal ? diferenca(max, normal[0]) : NaN;
        return existe(x) ? { sim: x >= menor && x < maior } : null;
      },
      houve: ({ max, normal }, d) => (existe(max[d]) ? diferenca(max[d], normal(d)[0]) >= TREGUA : null),
    };
    return {
      tipo: 'calor',
      ...a,
      valor: +a.valor.toFixed(1),
      depois: true,
      ...quantosPassam(dia(a.pico)),
      ...contar(regra, a.pico),
    };
  });
}

/** Em quantos por cento dos dias isso acontece, com ou sem aviso. */
function frequencia(regra, real, nd) {
  const dias = Array.from({ length: nd }, (_, d) => regra.houve(real, d)).filter((x) => x !== null);
  return dias.length ? Math.round((100 * dias.filter(Boolean).length) / dias.length) : null;
}

/**
 * Períodos fora do normal entre dois dias, pela definição de Huth.
 * @param acima quantos graus o dia passa do normal, para o lado procurado; NaN quando não se sabe
 * @returns [{ inicio, ate, dias, fortes, cauda }]; fortes: quantos dias passam do limite; cauda: último dia antes de
 *   outro abaixo da trégua, mesmo que depois de ate nenhum passe do limite
 */
export function periodos(acima, de, ate, limite, tregua) {
  const saida = [];
  for (let inicio = de; inicio <= ate; inicio++) {
    if (!(acima(inicio) >= limite)) continue;
    let soma = 0;
    let contados = 0;
    let [fim, fortes, cauda] = [inicio, 0, inicio];
    for (let k = inicio; k <= ate && acima(k) >= tregua; k++) {
      soma += acima(k);
      cauda = k;
      if (acima(k) < limite) continue;
      contados++;
      if (soma >= limite * (k - inicio + 1) - 1e-6) [fim, fortes] = [k, contados];
    }
    saida.push({ inicio, ate: fim, dias: fim - inicio + 1, fortes, cauda });
    inicio = fim;
  }
  return saida;
}

/** As ondas de calor que chegam até hoje ou começam nos próximos dias, em dias a partir de hoje. inicio é negativo quando já começou. */
export function ondasDeCalor(dia, { max, normal }, nd, passado) {
  const acima = (k) => {
    if (k < 0) {
      const d = nd + k;
      // dia que a estação não mediu inteiro: vale o previsto para ele, para a falha não zerar a conta
      return diferenca(existe(max[d]) ? max[d] : (passado(d, 0)?.max ?? NaN), normal(d)[0]);
    }
    const { max: previsto, normal: n } = dia(k) || {};
    return existe(previsto) && n ? diferenca(previsto, n[0]) : NaN;
  };
  return periodos(acima, -Math.min(PASSADO_DA_ONDA, nd), ANTECEDENCIAS.at(-1), QUENTE, TREGUA).filter((o) => o.cauda >= 0);
}
