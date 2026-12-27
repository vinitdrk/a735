// Forma compacta das séries: inteiros com a diferença para o valor anterior. O gzip rende bem mais assim.
// [22.3, 22.1, null, 22.4] com escala 10 vira [223, -2, null, 3].

/** Menor potência de 10 que transforma todos os valores em inteiros (até 3 casas). */
export function escalaDe(series) {
  let casas = 0;
  for (const serie of series) {
    for (const x of serie) {
      while (x != null && casas < 3 && Math.abs(Math.round(x * 10 ** casas) - x * 10 ** casas) > 1e-6) casas++;
    }
  }
  return 10 ** casas;
}

export function compactar(serie, escala) {
  const saida = [];
  let anterior = 0;
  for (let i = 0; i < serie.length; i++) {
    const x = serie[i];
    if (x == null || !Number.isFinite(x)) {
      saida.push(null);
      continue;
    }
    const inteiro = Math.round(x * escala);
    saida.push(inteiro - anterior);
    anterior = inteiro;
  }
  while (saida.length && saida.at(-1) === null) saida.pop();
  return saida;
}

/** Desfaz a compactação. Onde não há valor fica NaN. */
export function expandir(serie, escala, n = serie.length) {
  const saida = new Float64Array(n).fill(NaN);
  let atual = 0;
  for (let i = 0; i < serie.length; i++) {
    if (serie[i] === null) continue;
    atual += serie[i];
    saida[i] = atual / escala;
  }
  return saida;
}
