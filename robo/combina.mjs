// Previsão combinada da A735: máxima e mínima do dia, em duas etapas.
// 1. Média dos modelos: cada um perde o viés dos 30 dias anteriores e pesa pelo erro que teve nos 90 anteriores (1 / erro quadrático²).
// 2. Ajuste pelo tempo previsto (ajuste.mjs): desconta o que essa média costuma errar em dias parecidos.
// Para cada data do passado só entra o que veio antes dela: a medição até a véspera e, onde a estação falhou, o ERA5 depois de 6 dias.
import { ANTECEDENCIAS } from '../site/js/config.js';
import { existe } from '../site/js/numeros.js';
import { aprender, descrever } from './ajuste.mjs';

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
function conhecer({ F, C, regua, u, base, modelos }) {
  const media = (serie, dias, f) => {
    let soma = 0;
    let n = 0;
    for (let j = Math.max(0, u - dias); j < u; j++) {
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
 * @param tempo tempo[antecedência][dia] = { chuva, sol, orvalho } previstos, na média dos modelos
 * @param est medido na estação; era: ERA5 ajustado, para o que ela não mediu
 * @param hoje índice do dia de hoje
 * @param prox prox[k]: rodada atual para hoje + k, com { max: { modelo: valor }, min, tempo }
 * @param emitidas emitidas[variável][antecedência][dia]: o que o site publicou
 */
export function combinar({ d0, nd, F, tempo, est, era, hoje, prox, emitidas }) {
  const saida = { serie: {}, erro: {}, prox: [] };
  for (const v of ['max', 'min']) {
    saida.serie[v] = [];
    saida.erro[v] = [];
    /** O valor real do dia j que se conhece no dia u. */
    const regua = (j, u) => {
      if (existe(est[v][j])) return est[v][j];
      return u >= j + ATRASO_ERA ? (era?.[v][j] ?? NaN) : NaN;
    };

    let base = null; // previsões do mesmo dia, para os modelos novos
    let vespera = null; // média da antecedência anterior: a mesma rodada, um dia antes
    let atualVespera = NaN;
    for (const l of ANTECEDENCIAS) {
      // etapa 1: a média dos modelos em cada dia do passado e na rodada atual
      const f = F[v][l];
      const C = Object.fromEntries(Object.keys(f).map((m) => [m, new Float32Array(nd).fill(NaN)]));
      const media = new Float32Array(nd).fill(NaN);
      for (let d = 0; d < hoje; d++) {
        const { vies, peso } = conhecer({ F: f, C, regua, u: d - l, base });
        const corrigidas = {};
        for (const m in vies) if (existe(f[m]?.[d])) corrigidas[m] = C[m][d] = f[m][d] - vies[m];
        const b = junta(corrigidas, peso);
        if (b) media[d] = b.valor;
      }
      const atual =
        prox[l] && rodadaAtual(prox[l][v], conhecer({ F: f, C, regua, u: hoje, base, modelos: Object.keys(prox[l][v]) }));

      // etapa 2: o ajuste pelo tempo previsto
      vespera ??= media;
      const erros = media.map((x, d) => est[v][d] - x);
      const erroOntem = (d) => (l ? undefined : erros[d - 1] || 0);
      const tracos = Array.from({ length: hoje }, (_, d) =>
        descrever({ dia: d0 + d, tempo: tempo[l][d], valor: media[d], ontem: vespera[d - 1], erroOntem: erroOntem(d) }),
      );
      const corrigir = aprender(tracos, erros);
      const publicadas = emitidas[v][l] || {};
      const final = media.map((x, d) => {
        // o que foi mesmo publicado vale mais que a simulação
        if (d in publicadas) return publicadas[d];
        return x + ((tracos[d] && corrigir(tracos[d], d - l)) ?? 0);
      });
      if (atual) {
        const ontem = l ? atualVespera : media[hoje - 1];
        const x = descrever({ dia: d0 + hoje + l, tempo: prox[l].tempo, valor: atual.valor, ontem, erroOntem: erroOntem(hoje) });
        const ajuste = x && corrigir(x, hoje);
        saida.prox[l] = {
          ...saida.prox[l],
          [v]: { v: umaCasa(atual.valor + (ajuste ?? 0)), ajuste: existe(ajuste) ? umaCasa(ajuste) : null, m: atual.m },
        };
      }

      const erro = avaliacao({ B: final, F: f, C, medido: est[v], hoje });
      if (erro) {
        let soma = 0;
        let n = 0;
        for (let j = Math.max(0, hoje - DIAS_PESO); j < hoje; j++) {
          const real = regua(j, Infinity);
          if (!existe(real) || !existe(final[j])) continue;
          soma += Math.abs(final[j] - real);
          n++;
        }
        erro.m90 = n ? duasCasas(soma / n) : null;
      }
      saida.erro[v][l] = erro;
      saida.serie[v][l] = Array.from(final, (x) => (existe(x) ? umaCasa(x) : null));

      base ??= { F: f, C };
      vespera = media;
      atualVespera = atual?.valor ?? NaN;
    }
  }
  return saida;
}

/**
 * A média dos modelos na rodada atual e, por modelo:
 * [previsão corrigida, peso em %, erro sem correção, erro corrigido, erro emprestado do mesmo dia].
 */
function rodadaAtual(previstas, { vies, peso, erro }) {
  const corrigidas = {};
  for (const m in previstas) if (existe(previstas[m]) && vies[m] != null) corrigidas[m] = previstas[m] - vies[m];
  const b = junta(corrigidas, peso);
  if (!b) return null;
  const linha = ([m, x]) => {
    const fatia = peso[m] ? Math.round((100 * peso[m]) / b.total) : 0;
    return [m, [umaCasa(x), fatia, umaCasa(erro[m].cru), umaCasa(erro[m].corrigido), erro[m].emprestado ? 1 : 0]];
  };
  return { valor: b.valor, m: Object.fromEntries(Object.entries(corrigidas).map(linha)) };
}
