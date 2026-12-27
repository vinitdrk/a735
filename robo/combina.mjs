// Previsão combinada da A735: máxima e mínima do dia.
// Cada modelo perde o viés dos 30 dias anteriores e pesa pelo erro que teve nos 90 anteriores (1 / erro quadrático²).
// Para o passado, só entra o que o robô já saberia na data: ERA5 ajustado depois de 6 dias, medição depois que o INMET fecha o mês.
import { ANTECEDENCIAS } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';

export const DIAS_VIES = 30;
export const DIAS_PESO = 90;
/** Dias até o ERA5 de uma data ficar disponível. */
export const ATRASO_ERA = 6;
const MIN_VIES = 7;
const MIN_PESO = 10;
const MIN_MODELOS = 4;
/** Piso do erro quadrático (°C²): sem ele, um acerto por acaso levaria quase todo o peso. */
const PISO_ERRO = 0.05;

const umaCasa = (x) => +x.toFixed(1);
const duasCasas = (x) => +x.toFixed(2);
const quadrado = (x) => x * x;
const igual = (x) => x;

/** Dia em que o INMET costuma publicar o mês do dia d: o quinto do mês seguinte. */
const publicadoEm = (d) => {
  const t = new Date(d * 864e5);
  return Math.round(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1) / 864e5) + 4;
};

/**
 * O que se sabe de cada modelo no dia u.
 *
 * Modelo novo, sem previsões guardadas nessa antecedência, usa o viés das previsões do mesmo dia e o erro delas
 * vezes o quanto os outros pioram com a antecedência, sem nunca pesar mais que o melhor modelo com histórico próprio.
 *
 * @param F previsões: F[modelo][dia]; C: as mesmas, corrigidas
 * @param regua (j, u) → valor real do dia j conhecido no dia u
 * @param base {F, C} do mesmo dia, para os modelos novos
 * @param modelos se vier, calcula também o erro mostrado na tabela
 */
function aprende({ F, C, regua, u, base, modelos }) {
  const media = (serie, dias, f) => {
    let soma = 0;
    let n = 0;
    for (let j = Math.max(0, u - dias - ATRASO_ERA); j < u; j++) {
      const real = regua(j, u);
      const x = serie?.[j];
      if (!existe(real) || !existe(x)) continue;
      soma += f(x - real);
      n++;
    }
    return { valor: n ? soma / n : 0, n };
  };

  const vies = {};
  const quadratico = {};
  const doMesmoDia = {};
  const erro = {};
  const novos = [];
  for (const m of modelos || Object.keys(F)) {
    let v = media(F[m], DIAS_VIES, igual);
    const emprestado = v.n < MIN_VIES && Boolean(base);
    if (emprestado) v = media(base.F[m], DIAS_VIES, igual);
    if (v.n >= MIN_VIES) vies[m] = v.valor;

    if (base) {
      const e0 = media(base.C[m], DIAS_PESO, quadrado);
      if (e0.n >= MIN_PESO) doMesmoDia[m] = e0.valor;
    }
    const e = media(C[m], DIAS_PESO, quadrado);
    if (e.n >= MIN_PESO) quadratico[m] = e.valor;
    else if (doMesmoDia[m]) novos.push(m);

    if (modelos) {
      const fonte = e.n < MIN_PESO && base ? base : { F, C };
      erro[m] = {
        cru: media(fonte.F[m], DIAS_PESO, Math.abs).valor,
        corrigido: media(fonte.C[m], DIAS_PESO, Math.abs).valor,
        emprestado: emprestado || e.n < MIN_PESO,
      };
    }
  }

  const comHistorico = Object.keys(quadratico);
  const melhor = Math.min(...comHistorico.map((m) => quadratico[m]));
  const pioras = comHistorico
    .filter((m) => doMesmoDia[m])
    .map((m) => quadratico[m] / doMesmoDia[m])
    .sort((a, b) => a - b);
  if (pioras.length >= MIN_MODELOS)
    for (const m of novos) quadratico[m] = Math.max(melhor, doMesmoDia[m] * pioras[pioras.length >> 1]);

  const peso = Object.fromEntries(Object.entries(quadratico).map(([m, e]) => [m, 1 / Math.max(e, PISO_ERRO) ** 2]));
  return { vies, peso, erro };
}

/** Média ponderada das previsões corrigidas. Com menos de 4 modelos não há combinação. */
function junta(valores, peso) {
  let soma = 0;
  let total = 0;
  let n = 0;
  for (const m in valores) {
    if (!existe(valores[m]) || !peso[m]) continue;
    soma += valores[m] * peso[m];
    total += peso[m];
    n++;
  }
  return n >= MIN_MODELOS ? { valor: soma / total, total } : null;
}

/** Quanto a combinada errou no último ano, só contra dias medidos na estação, ao lado do melhor modelo sozinho. */
function avaliacao({ B, F, C, medido, hoje }) {
  const dias = [];
  for (let d = Math.max(0, hoje - 365); d < hoje; d++) if (existe(medido[d]) && existe(B[d])) dias.push(d);
  const n = dias.length;
  if (n < 30) return null;
  const erros = dias.map((d) => medido[d] - B[d]).sort((a, b) => a - b);
  const quantil = (p) => umaCasa(erros[Math.round(p * (n - 1))]);
  const melhorDe = (series) => {
    let melhor = null;
    for (const m in series) {
      const com = dias.filter((d) => existe(series[m][d]));
      if (com.length <= 0.8 * n) continue;
      const mae = com.reduce((s, d) => s + Math.abs(series[m][d] - medido[d]), 0) / com.length;
      if (!melhor || mae < melhor[1]) melhor = [m, mae];
    }
    return melhor && [melhor[0], duasCasas(melhor[1])];
  };
  return {
    n,
    mae: duasCasas(erros.reduce((s, x) => s + Math.abs(x), 0) / n),
    lo: quantil(0.1),
    hi: quantil(0.9),
    ate2: Math.round((100 * erros.filter((x) => Math.abs(x) <= 2).length) / n),
    cru: melhorDe(F),
    cor: melhorDe(C),
  };
}

/**
 * @param F F[variável][antecedência][modelo] = Float32Array(nd)
 * @param est medido na estação; era: ERA5 ajustado, para o que ela não mediu
 * @param hoje índice do dia de hoje
 * @param prox prox[k][variável][modelo]: rodada atual para hoje + k
 * @param emitidas emitidas[variável][antecedência][dia]: o que o site publicou
 */
export function combinar({ d0, nd, F, est, era, hoje, prox, emitidas }) {
  const saida = { serie: {}, erro: {}, prox: [] };
  const publicado = (j) => publicadoEm(j + d0) - d0;
  for (const v of ['max', 'min']) {
    saida.serie[v] = [];
    saida.erro[v] = [];
    const doEra = (j) => era?.[v][j] ?? NaN;
    const sabidoEm = (j, u) => {
      if (u >= publicado(j) && existe(est[v][j])) return est[v][j];
      return u >= j + ATRASO_ERA ? doEra(j) : NaN;
    };
    const sabidoAgora = (j) => (existe(est[v][j]) ? est[v][j] : doEra(j));

    let base = null;
    for (const l of ANTECEDENCIAS) {
      const f = F[v][l];
      const C = Object.fromEntries(Object.keys(f).map((m) => [m, new Float32Array(nd).fill(NaN)]));
      const B = new Float32Array(nd).fill(NaN);
      for (let d = 0; d < hoje; d++) {
        const { vies, peso } = aprende({ F: f, C, regua: sabidoEm, u: d - l, base });
        const corrigidas = {};
        for (const m in vies) if (existe(f[m]?.[d])) corrigidas[m] = C[m][d] = f[m][d] - vies[m];
        const b = junta(corrigidas, peso);
        if (b) B[d] = b.valor;
      }
      // o que foi mesmo publicado vale mais que a simulação
      for (const d in emitidas[v][l] || {}) B[d] = emitidas[v][l][d];

      const erro = avaliacao({ B, F: f, C, medido: est[v], hoje });
      if (erro) {
        let soma = 0;
        let n = 0;
        for (let j = Math.max(0, hoje - DIAS_PESO - ATRASO_ERA); j < hoje; j++) {
          const real = sabidoAgora(j);
          if (!existe(real) || !existe(B[j])) continue;
          soma += Math.abs(B[j] - real);
          n++;
        }
        erro.m90 = n ? duasCasas(soma / n) : null;
      }
      saida.erro[v][l] = erro;
      saida.serie[v][l] = Array.from(B, (x) => (existe(x) ? umaCasa(x) : null));

      if (prox[l])
        saida.prox[l] = {
          ...saida.prox[l],
          [v]: emitir(prox[l][v], aprende({ F: f, C, regua: sabidoAgora, u: hoje, base, modelos: Object.keys(prox[l][v]) })),
        };
      base ??= { F: f, C };
    }
  }
  return saida;
}

/** A previsão de agora: valor e, por modelo, [previsão corrigida, peso em %, erro sem correção, erro corrigido, erro emprestado do mesmo dia]. */
function emitir(previstas, { vies, peso, erro }) {
  const corrigidas = {};
  for (const m in previstas) if (existe(previstas[m]) && vies[m] != null) corrigidas[m] = previstas[m] - vies[m];
  const b = junta(corrigidas, peso);
  if (!b) return null;
  const linha = ([m, x]) => {
    const fatia = peso[m] ? Math.round((100 * peso[m]) / b.total) : 0;
    return [m, [umaCasa(x), fatia, umaCasa(erro[m].cru), umaCasa(erro[m].corrigido), erro[m].emprestado ? 1 : 0]];
  };
  return { v: umaCasa(b.valor), m: Object.fromEntries(Object.entries(corrigidas).map(linha)) };
}
