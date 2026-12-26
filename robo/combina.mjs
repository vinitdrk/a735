// Previsão combinada da A735: máxima e mínima do dia.
// Cada modelo perde o vies dos 30 dias anteriores e pesa pelo erro que teve nos 90 anteriores (1 / erro quadrático²).
// Para o passado, só entra o que o robô já saberia na data: ERA5 ajustado depois de 6 dias, medição depois que o INMET fecha o mês.
export const JV = 30, JP = 90, ATRASO = 6;
const ok = x => x === x && x != null, r1 = x => +x.toFixed(1), r2 = x => +x.toFixed(2);
const fechou = d => { const t = new Date(d * 864e5); return Math.round(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1) / 864e5) + 4 }; // dia em que o mês de d costuma sair

/* F[modelo][dia]: previsão; est e era: régua por dia; devolve o vies e o peso de cada modelo para uma emissão no dia u */
function aprende(F, C, regua, u) {
  const vies = {}, peso = {};
  for (const m in F) {
    let s = 0, n = 0; for (let j = Math.max(0, u - JV - ATRASO); j < u; j++) { const t = regua(j, u); if (ok(t) && ok(F[m][j])) { s += F[m][j] - t; n++ } }
    if (n >= 7) vies[m] = s / n;
    let q = 0, k = 0; for (let j = Math.max(0, u - JP - ATRASO); j < u; j++) { const t = regua(j, u); if (ok(t) && ok(C[m][j])) { q += (C[m][j] - t) ** 2; k++ } }
    if (k >= 10) peso[m] = 1 / Math.max(q / k, .05) ** 2;
  }
  return { vies, peso };
}
function junta(x, peso) { // x: {modelo: valor corrigido}
  let s = 0, w = 0, n = 0; for (const m in x) if (ok(x[m]) && peso[m]) { s += x[m] * peso[m]; w += peso[m]; n++ } return n >= 4 ? [s / w, w] : null }

export function combinar({ d0, nd, F, est, era, hoje, prox, emitidas }) {
  // F[var][antecedência][modelo] = Float32Array(nd); hoje: índice do dia; prox[k][var][modelo]: rodada atual para hoje + k
  const saida = { serie: {}, erro: {}, prox: [] }, tabela = [], fechouDe = j => fechou(j + d0) - d0;
  for (const v of ['max', 'min']) {
    saida.serie[v] = []; saida.erro[v] = [];
    const passado = (j, u) => u >= fechouDe(j) && ok(est[v][j]) ? est[v][j] : u >= j + ATRASO ? era?.[v][j] ?? NaN : NaN, agora = j => ok(est[v][j]) ? est[v][j] : era?.[v][j] ?? NaN;
    for (let l = 0; l < 8; l++) {
      const f = F[v][l], C = {}, B = new Float32Array(nd).fill(NaN); for (const m in f) C[m] = new Float32Array(nd).fill(NaN);
      for (let d = 0; d < hoje; d++) {
        const { vies, peso } = aprende(f, C, passado, d - l), x = {}; for (const m in vies) if (ok(f[m][d])) x[m] = C[m][d] = f[m][d] - vies[m];
        const b = junta(x, peso); if (b) B[d] = b[0];
      }
      for (const d in emitidas[v][l] || {}) B[d] = emitidas[v][l][d]; // o que foi mesmo publicado vale mais que a simulação
      // erro no último ano, só contra dias medidos na estação
      const e = [], cru = {}, cor = {}; let n = 0; const ds = []; for (let d = Math.max(0, hoje - 365); d < hoje; d++) if (ok(est[v][d]) && ok(B[d])) { ds.push(d); e.push(est[v][d] - B[d]) }
      for (const [o, S] of [[cru, f], [cor, C]]) for (const m in S) { const z = ds.filter(d => ok(S[m][d])); if (z.length > .8 * ds.length && z.length) o[m] = z.reduce((s, d) => s + Math.abs(S[m][d] - est[v][d]), 0) / z.length }
      n = e.length; e.sort((a, b) => a - b); const q = p => n ? e[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))] : null, melhor = o => Object.entries(o).sort((a, b) => a[1] - b[1]).slice(0, 1).map(([m, x]) => [m, r2(x)])[0] || null;
      saida.erro[v][l] = n >= 30 ? { n, mae: r2(e.reduce((s, x) => s + Math.abs(x), 0) / n), lo: r1(q(.1)), hi: r1(q(.9)), ate2: Math.round(100 * e.filter(x => Math.abs(x) <= 2).length / n), cru: melhor(cru), cor: melhor(cor) } : null;
      saida.serie[v][l] = Array.from(B, x => ok(x) ? r1(x) : null);
      if (prox[l]) { // emissão de agora para hoje + l
        const { vies, peso } = aprende(f, C, agora, hoje), x = {}; for (const m in prox[l][v]) if (ok(prox[l][v][m]) && vies[m] != null) x[m] = prox[l][v][m] - vies[m];
        const b = junta(x, peso); (tabela[l] ??= {})[v] = b && { v: r1(b[0]), m: Object.fromEntries(Object.entries(x).map(([m, y]) => [m, [r1(y), peso[m] ? Math.round(100 * peso[m] / b[1]) : 0]])) };
      }
    }
  }
  saida.prox = tabela; return saida;
}
