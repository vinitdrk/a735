// Previsão combinada da A735: máxima e mínima do dia, em duas etapas.
// 1. Média dos modelos: cada um perde o próprio viés e pesa pelo erro que costuma ter. Nas duas contas os dias recentes valem
//    mais (memoria.mjs).
// 2. Ajuste pelo tempo previsto (ajuste.mjs): desconta o que essa média costuma errar em dias parecidos.
// Para cada data do passado só entra o que veio antes dela: a medição até a véspera e, onde a estação falhou, o ERA5 depois de 6 dias.
import { ANTECEDENCIAS, MODELOS } from '../site/js/config.js';
import { existe, media } from '../site/js/numeros.js';
import { aprender, descrever } from './ajuste.mjs';
import { margens } from './margem.mjs';
import { chegadas, lembrar } from './memoria.mjs';

const MIN_VIES = 7;
const MIN_PESO = 10;
const MIN_MODELOS = 4;
/** Com poucos dias, parte do viés medido é acaso: desconta n / (n + 30) dele. */
const FREIO_VIES = 30;
/** Piso do erro quadrático (°C²): sem ele, um acerto por acaso levaria quase todo o peso. */
const PISO_ERRO = 0.05;
const DE_IA = new Set(MODELOS.filter((m) => m.ia).map((m) => m.id));

const umaCasa = (x) => +x.toFixed(1);
const duasCasas = (x) => +x.toFixed(2);

/** Média ponderada das previsões corrigidas. Com menos de 4 modelos não há combinação. */
function junta(corrigidas, peso) {
  let soma = 0;
  let total = 0;
  let n = 0;
  for (const m in corrigidas) {
    if (!peso[m]) continue;
    soma += corrigidas[m] * peso[m];
    total += peso[m];
    n++;
  }
  if (n < MIN_MODELOS) return null;
  const valores = Object.values(corrigidas);
  const centro = media(valores);
  const grupo = (deIa) => media(Object.keys(corrigidas).flatMap((m) => (DE_IA.has(m) === deIa ? corrigidas[m] : [])));
  return {
    valor: soma / total,
    total,
    /** Quanto os modelos de IA preveem a mais que os físicos; 0 quando falta um dos grupos. */
    ia: grupo(true) - grupo(false) || 0,
    /** Desvio padrão entre os modelos. */
    desacordo: Math.sqrt(media(valores.map((x) => (x - centro) ** 2))),
  };
}

/**
 * O histórico de uma variável numa antecedência: quanto cada modelo costumava errar em cada data.
 *
 * Modelo sem previsões guardadas aqui (novo, ou com rodada curta) usa a antecedência menor mais próxima que tiver: o viés de lá
 * e o erro de lá vezes o quanto os outros pioram até aqui. Nunca pesa mais que o melhor com histórico próprio.
 */
class Historico {
  /**
   * @param F previsões: F[modelo][dia]; real: valor medido ou do ERA5 em cada dia
   * @param chegam quando cada valor real ficou conhecido (memoria.mjs)
   * @param menores os históricos das antecedências menores, da mais próxima para o próprio dia
   */
  constructor({ F, l, real, chegam, menores }) {
    Object.assign(this, { F, C: {}, vieses: {}, quadrados: {}, real, chegam, menores });
    for (const m in F) this.vieses[m] = this.#lembrar(F[m], (x) => x);
    for (const m in F) {
      this.C[m] = F[m].map((x, d) => x - (this.vies(m, d - l) ?? NaN));
      this.quadrados[m] = this.#lembrar(this.C[m], (x) => x * x);
    }
  }
  #lembrar(serie, f) {
    return lembrar(
      serie.map((x, d) => f(x - this.real[d])),
      this.chegam,
    );
  }
  /** O primeiro histórico, a partir deste, em que o modelo tinha dias bastantes no dia u. */
  #com(qual, m, u, minimo) {
    return [this, ...this.menores].find((h) => h[qual][m]?.dias[u] >= minimo);
  }

  /** Quanto descontar do modelo no dia u, ou null se ainda não se sabe. */
  vies(m, u) {
    const h = this.#com('vieses', m, u, MIN_VIES);
    if (!h) return null;
    const { media: erro, dias } = h.vieses[m];
    return (erro[u] * dias[u]) / (dias[u] + FREIO_VIES);
  }

  /** O peso de cada modelo no dia u: 1 / erro quadrático. */
  pesos(modelos, u) {
    const proprio = {};
    const deLa = {};
    for (const m of modelos) {
      const h = this.#com('quadrados', m, u, MIN_PESO);
      if (h === this) proprio[m] = this.quadrados[m].media[u];
      else if (h) deLa[m] = h.quadrados;
    }
    const erros = { ...proprio };
    for (const [m, la] of Object.entries(deLa)) {
      const pioras = Object.keys(proprio)
        .filter((outro) => la[outro]?.dias[u] >= MIN_PESO && la[outro].media[u])
        .map((outro) => proprio[outro] / la[outro].media[u])
        .sort((a, b) => a - b);
      if (pioras.length < MIN_MODELOS) continue;
      const melhor = Math.min(...Object.values(proprio));
      erros[m] = Math.max(melhor, la[m].media[u] * pioras[pioras.length >> 1]);
    }
    return Object.fromEntries(Object.entries(erros).map(([m, e]) => [m, 1 / Math.max(e, PISO_ERRO)]));
  }

  /** A média ponderada dos modelos com o que se sabia no dia u. */
  juntar(previstas, u) {
    const corrigidas = {};
    for (const m in previstas) {
      const vies = this.vies(m, u);
      if (existe(previstas[m]) && vies !== null) corrigidas[m] = previstas[m] - vies;
    }
    const peso = this.pesos(Object.keys(corrigidas), u);
    const junto = junta(corrigidas, peso);
    return junto && { ...junto, corrigidas, peso };
  }

  /** Erro médio recente de um modelo, sem e com a correção, como aparece na tabela. */
  erroDe(m, u) {
    const h = this.#com('quadrados', m, u, MIN_PESO) ?? this;
    const erro = (serie) => (serie ? h.#lembrar(serie, Math.abs).media[u] : NaN);
    return { cru: erro(h.F[m]), corrigido: erro(h.C[m]), emprestado: h !== this };
  }
}

/** Quanto a combinada errou no último ano, só contra dias medidos na estação, ao lado do melhor modelo sozinho. */
function avaliacao({ B, F, C, medido, hoje }) {
  const dias = [];
  for (let d = Math.max(0, hoje - 365); d < hoje; d++) if (existe(medido[d]) && existe(B[d])) dias.push(d);
  const n = dias.length;
  if (n < 30) return null;
  const erros = dias.map((d) => Math.abs(medido[d] - B[d]));
  const melhorDe = (series) => {
    let melhor = null;
    for (const m in series) {
      const com = dias.filter((d) => existe(series[m][d]));
      if (com.length <= 0.8 * n) continue;
      const mae = media(com.map((d) => Math.abs(series[m][d] - medido[d])));
      if (!melhor || mae < melhor[1]) melhor = [m, mae];
    }
    return melhor && [melhor[0], duasCasas(melhor[1])];
  };
  return {
    n,
    mae: duasCasas(media(erros)),
    ate2: Math.round((100 * erros.filter((x) => x <= 2).length) / n),
    cru: melhorDe(F),
    cor: melhorDe(C),
  };
}

/**
 * @param F F[variável][antecedência][modelo] = Float32Array(nd)
 * @param tempo tempo[antecedência][dia] = { chuva, sol, orvalho, vento } previstos, na média dos modelos
 * @param est medido na estação; era: ERA5 ajustado, para o que ela não mediu
 * @param hoje índice do dia de hoje
 * @param prox prox[k]: rodada atual para hoje + k, com { max: { modelo: valor }, min, tempo }
 * @param longe os dias depois do último de prox, no mesmo formato
 * @param emitidas emitidas[variável][antecedência][dia]: o que o site publicou
 */
export function combinar({ d0, nd, F, tempo, est, era, hoje, prox, longe = [], emitidas }) {
  const saida = { serie: {}, erro: {}, prox: [], longe: [] };
  for (const v of ['max', 'min']) {
    saida.serie[v] = [];
    saida.erro[v] = [];
    const real = Float32Array.from({ length: nd }, (_, d) => (existe(est[v][d]) ? est[v][d] : (era?.[v][d] ?? NaN)));
    const chegam = chegadas(est[v], era?.[v], hoje);

    const menores = []; // os históricos das antecedências já feitas, da mais próxima para o próprio dia
    const faixaCom = []; // por antecedência: do desacordo entre os modelos à faixa de 80%
    const atuais = [];
    let vespera = null; // a antecedência anterior: a mesma rodada, um dia antes
    let ultima = null; // a receita da maior antecedência, que a previsão estendida repete
    for (const l of ANTECEDENCIAS) {
      // etapa 1: a média dos modelos em cada dia do passado e na rodada atual
      const historico = new Historico({ F: F[v][l], l, real, chegam, menores });
      const juntos = Array.from({ length: hoje }, (_, d) =>
        historico.juntar(Object.fromEntries(Object.entries(F[v][l]).map(([m, serie]) => [m, serie[d]])), d - l),
      );
      const atual = prox[l] && historico.juntar(prox[l][v], hoje);
      atuais.push(atual);

      // etapa 2: o ajuste pelo tempo previsto
      const daVespera = { juntos: vespera ?? juntos, tempo: tempo[Math.max(0, l - 1)] };
      const erros = juntos.map((x, d) => (x ? est[v][d] - x.valor : NaN));
      const erroOntem = (d) => (l ? undefined : erros[d - 1] || 0);
      const traco = (d, junto, previsto, ontem, tempoOntem) =>
        junto && ontem && tempoOntem
          ? descrever({
              dia: d0 + d,
              tempo: previsto,
              ...junto,
              ontem: ontem.valor,
              solOntem: tempoOntem.sol,
              erroOntem: erroOntem(d),
            })
          : null;
      const tracos = juntos.map((x, d) => traco(d, x, tempo[l][d], daVespera.juntos[d - 1], daVespera.tempo[d - 1]));
      const corrigir = aprender(tracos, erros);
      const publicadas = emitidas[v][l] || {};
      const final = Float32Array.from(juntos, (x, d) => {
        // o que foi mesmo publicado vale mais que a simulação
        if (d in publicadas) return publicadas[d];
        return x ? x.valor + ((tracos[d] && corrigir(tracos[d], d - l)) ?? 0) : NaN;
      });
      if (atual) {
        const ontem = l ? [atuais[l - 1], prox[l - 1].tempo] : [juntos[hoje - 1], tempo[0][hoje - 1]];
        const x = traco(hoje + l, atual, prox[l].tempo, ...ontem);
        const ajuste = x && corrigir(x, hoje);
        const linha = ([m, valor]) => {
          const { cru, corrigido, emprestado } = historico.erroDe(m, hoje);
          const fatia = Math.round((100 * (atual.peso[m] || 0)) / atual.total);
          return [m, [umaCasa(valor), fatia, umaCasa(cru), umaCasa(corrigido), emprestado ? 1 : 0]];
        };
        saida.prox[l] = {
          ...saida.prox[l],
          [v]: {
            v: umaCasa(atual.valor + (ajuste ?? 0)),
            ajuste: existe(ajuste) ? umaCasa(ajuste) : null,
            m: Object.fromEntries(Object.entries(atual.corrigidas).map(linha)),
          },
        };
      }

      const desvios = final.map((x, d) => est[v][d] - x);
      faixaCom.push(
        margens(
          desvios,
          juntos.map((x) => x?.desacordo ?? NaN),
          v === 'min',
        ),
      );
      const erro = avaliacao({ B: final, F: F[v][l], C: historico.C, medido: est[v], hoje });
      if (erro) {
        const absolutos = final.map((x, d) => Math.abs(x - real[d]));
        erro.recente = duasCasas(lembrar(absolutos, chegam).media[hoje]);
      }
      saida.erro[v][l] = erro;
      saida.serie[v][l] = Array.from(final, (x) => (existe(x) ? umaCasa(x) : null));

      menores.unshift(historico);
      vespera = juntos;
      ultima = { historico, traco, corrigir };
    }
    // não há previsões guardadas para mais longe: valem o viés, os pesos e o ajuste da maior antecedência
    let ontem = [atuais.at(-1), prox.at(-1)?.tempo];
    longe.forEach((p, i) => {
      const atual = ultima.historico.juntar(p[v], hoje);
      const x = ultima.traco(hoje + prox.length + i, atual, p.tempo, ...ontem);
      const ajuste = x && ultima.corrigir(x, hoje);
      saida.longe[i] = { ...saida.longe[i], [v]: atual ? atual.valor + (ajuste ?? 0) : null };
      ontem = [atual, p.tempo];
    });
    // Os erros guardados do próprio dia são das últimas horas, e a faixa de hoje sairia estreita demais. Com as rodadas da
    // madrugada, a largura certa fica entre ela e a de 1 dia antes: a 60% do caminho, em 916 dias de IFS, AIFS e GFS.
    const doDia = (k, desacordo) => {
      const [perto, longe] = [faixaCom[k](desacordo), faixaCom[Math.max(1, k)](desacordo)];
      return perto && longe && perto.map((x, i) => x + 0.6 * (longe[i] - x));
    };
    atuais.forEach((atual, k) => {
      const lados = atual && doDia(k, atual.desacordo);
      if (lados) saida.prox[k][v].faixa = lados.map((x) => umaCasa(saida.prox[k][v].v + x));
    });
  }
  return saida;
}
