// Avisos da aba Previsão: o que os modelos, juntos, indicam de fora do comum nos próximos dias.
// Cada regra é a mesma para hoje e para o passado. Assim o aviso sai com a frequência com que ela já se confirmou na A735.
import { ANTECEDENCIAS } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';

/** Dias seguidos de calor, 5 °C acima da média do mês, para o INMET chamar de onda de calor. */
export const DIAS_DE_ONDA = 5;
/** Com menos avisos no passado que isto, não dá para dizer com que frequência eles se confirmam. */
const MIN_AVISOS = 10;

export const mediana = (lista) => {
  const a = [...lista].sort((x, y) => x - y);
  const meio = a.length >> 1;
  return a.length % 2 ? a[meio] : (a[meio - 1] + a[meio]) / 2;
};

/** Quando pelo menos esta fração dos modelos passa do limite, é aviso. */
const consenso = (valores, limite, fracao, minimo) => {
  const v = Object.values(valores || {}).filter(existe);
  if (v.length < minimo) return null;
  const quantos = v.filter((x) => x >= limite).length;
  return { sim: quantos / v.length >= fracao, quantos, total: v.length, valor: Math.max(...v), forca: quantos / v.length };
};

const mudou = (dia, k) => {
  const [a, b] = [dia(k)?.max, dia(k - 2)?.max];
  return existe(a) && existe(b) ? a - b : null;
};

/**
 * preve(dia, k): o que os modelos indicam para o dia k da rodada; dia(k) dá o dia previsto ou, antes de hoje, o medido.
 *   Devolve null quando não dá para saber, ou { sim, forca, valor, quantos, total }.
 * houve(real, d): se aconteceu mesmo no dia d, ou null.
 */
export const REGRAS = {
  calor: {
    preve(dia, k) {
      const { max, normal } = dia(k) || {};
      if (!existe(max) || !normal) return null;
      return { sim: max >= normal[0] + 5, valor: max, forca: max - normal[0] };
    },
    houve: ({ max, normal }, d) => (existe(max[d]) ? max[d] >= normal(d)[0] + 5 : null),
  },
  frio: {
    preve(dia, k) {
      const { max, min, normal } = dia(k) || {};
      if (!existe(max) || !existe(min) || !normal) return null;
      const falta = Math.max(normal[1] - 5 - min, normal[0] - 6 - max);
      return { sim: falta >= 0, valor: min, forca: falta };
    },
    houve: ({ max, min, normal }, d) =>
      existe(max[d]) && existe(min[d]) ? min[d] <= normal(d)[1] - 5 || max[d] <= normal(d)[0] - 6 : null,
  },
  // Na relva faz em média 4 °C menos que no abrigo (ESALQ): com 4 °C na estação já pode gelar. Nas noites de geada a previsão
  // sai 1 a 2 °C quente demais, por isso avisa a partir de 5 °C.
  geada: {
    preve(dia, k) {
      const { min } = dia(k) || {};
      return existe(min) ? { sim: min <= 5, valor: min, forca: -min } : null;
    },
    houve: ({ min }, d) => (existe(min[d]) ? min[d] <= 4 : null),
  },
  queda: {
    preve(dia, k) {
      const x = mudou(dia, k);
      return x === null ? null : { sim: x <= -6, valor: x, forca: -x };
    },
    houve: ({ max }, d) => (existe(max[d]) && existe(max[d - 2]) ? max[d] - max[d - 2] <= -6 : null),
  },
  subida: {
    preve(dia, k) {
      const x = mudou(dia, k);
      return x === null ? null : { sim: x >= 5, valor: x, forca: x };
    },
    houve: ({ max }, d) => (existe(max[d]) && existe(max[d - 2]) ? max[d] - max[d - 2] >= 5 : null),
  },
  chuva: {
    limite: 20,
    preve: (dia, k) => consenso(dia(k)?.mm, 20, 1 / 3, 4),
    houve: ({ forte }, d) => forte[d] ?? null,
  },
  // O CAPE não entra: ficou alto em um terço dos dias, e juntá-lo à chuva e à rajada não fez acertar mais.
  temporal: {
    limite: 40,
    preve(dia, k) {
      const rajada = Object.values(dia(k)?.rajada || {}).filter(existe);
      const chove = consenso(dia(k)?.mm, 1, 0.5, 4);
      if (rajada.length < 3 || !chove) return null;
      const valor = mediana(rajada);
      const quantos = rajada.filter((x) => x >= 40).length;
      return { sim: chove.sim && valor >= 40, valor, forca: valor, quantos, total: rajada.length };
    },
    houve: ({ temporal }, d) => temporal[d] ?? null,
  },
  seco: {
    preve(dia, k) {
      const v = Object.values(dia(k)?.umidade || {}).filter(existe);
      if (v.length < 4) return null;
      const valor = mediana(v);
      return { sim: valor <= 20, valor, forca: -valor };
    },
    houve: ({ umidade }, d) => (existe(umidade[d]) ? umidade[d] <= 20 : null),
  },
};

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
  return avisos >= MIN_AVISOS ? Math.min(90, Math.max(10, Math.round((10 * certos) / avisos) * 10)) : null;
}

/**
 * @param dia dia(k) da rodada atual
 * @param passado passado(u, k): o dia u + k como a rodada do dia u previa; com k negativo, o medido
 * @param real { max, min, umidade, forte, temporal, normal(d) } medidos, por dia
 * @returns [{ tipo, de, ate, pico, valor, quantos?, total?, limite?, acerto, comum, seguidos? }], com os dias contados a partir
 *   de hoje. acerto: % dos avisos assim que se confirmaram; comum: % de todos os dias em que isso acontece
 */
export function avisos({ dia, passado, real, nd }) {
  const saida = [];
  for (const [tipo, regra] of Object.entries(REGRAS)) {
    const grupos = [];
    for (const k of ANTECEDENCIAS) {
      const p = regra.preve(dia, k);
      if (!p?.sim) continue;
      const ultimo = grupos.at(-1);
      if (ultimo?.ate === k - 1) {
        ultimo.ate = k;
        if (p.forca > ultimo.p.forca) Object.assign(ultimo, { p, pico: k });
      } else grupos.push({ de: k, ate: k, pico: k, p });
    }
    if (!grupos.length) continue;
    const placar = conferir(regra, passado, real, nd);
    const comum = frequencia(regra, real, nd);
    for (const { de, ate, pico, p } of grupos) {
      const aviso = { tipo, de, ate, pico, valor: +p.valor.toFixed(1), acerto: confirmados(placar, pico), comum };
      if (p.total) Object.assign(aviso, { quantos: p.quantos, total: p.total, limite: regra.limite });
      if (tipo === 'calor') {
        const { maximas = [], normal } = dia(pico);
        Object.assign(aviso, { quantos: maximas.filter((x) => x >= normal[0] + 5).length, total: maximas.length });
        aviso.seguidos = diasSeguidos(real, nd, de) + ate - de + 1;
      }
      saida.push(aviso);
    }
  }
  // a volta do calor já está dita no aviso de calor
  const temCalor = (k) => saida.some((a) => a.tipo === 'calor' && k >= a.de && k <= a.ate);
  return saida.filter((a) => a.tipo !== 'subida' || !temCalor(a.pico)).sort((a, b) => a.de - b.de);
}

/** Em quantos por cento dos dias isso acontece, com ou sem aviso. */
function frequencia(regra, real, nd) {
  const dias = Array.from({ length: nd }, (_, d) => regra.houve(real, d)).filter((x) => x !== null);
  return dias.length ? Math.round((100 * dias.filter(Boolean).length) / dias.length) : null;
}

/** Dias de calor já medidos, emendados no que começa hoje. */
function diasSeguidos({ max, normal }, nd, de) {
  let n = 0;
  if (de === 0) while (existe(max[nd - 1 - n]) && max[nd - 1 - n] >= normal(nd - 1 - n)[0] + 5) n++;
  return n;
}
