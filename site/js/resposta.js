// A resposta em palavras: o título, o resumo e a ressalva da aba Validação.
import { COL } from './config.js';
import { existe, numero, plural } from './numeros.js';
import { intervalo } from './tempo.js';

/** "1,1 °C", sem quebrar a linha no meio; porcentagem vai colada: "8,4%". */
export const comUnidade = (x, casas, unidade) => numero(x, casas) + (unidade === '%' ? '' : '\u00a0') + unidade;

/** Casas decimais do erro no texto: o bastante para diferenciar, sem fingir precisão. */
const casasNoTexto = (c) => (c.escala > 6 && c.casas < 1 ? 0 : 1);

const quandoFoiFeita = (antes) =>
  antes ? `com previsões feitas ${antes} ${plural(antes, 'dia', 'dias')} antes` : 'com previsões do mesmo dia';

/**
 * @param op.c variável; op.antes antecedência; op.vies se o viés foi corrigido
 * @param op.linhas, op.indices o ranking; op.O medido; op.doEra o que veio do ERA5
 * @param op.eixo eixo do tempo; op.hoje dia de hoje
 * @param op.ausentes nomes dos modelos sem dados no período
 */
export function escreverResposta({ c, antes, vies, linhas, indices, O, doEra, eixo, hoje, ausentes }) {
  const inteiros = linhas.filter((l) => !l.modelo.referencia && !l.parcial);
  const [primeiro, segundo] = inteiros.length ? inteiros : linhas.filter((l) => !l.modelo.referencia);
  const nome = primeiro.modelo.nome;
  const total = primeiro.q.n;
  const casas = casasNoTexto(c);
  const erro = (l) => comUnidade(l.q.mae, casas, c.unidade);
  const doEra5 = indices.reduce((n, i) => n + doEra[i], 0);

  // com o ERA5 na maior parte da amostra, dizer "acertou" seria demais
  const maisEra = doEra5 > 0.5 * total;
  const titulo = maisEra
    ? `${vies ? `Sem o viés, ${nome} é o que mais se aproxima` : `${nome} foi o que mais se aproximou`} do ERA5 n${c.artigo}`
    : `${vies ? `Sem o viés, ${nome} é o que mais acerta` : `${nome} foi o que mais acertou`} ${c.artigo}`;

  const resumo = [`Errou ${erro(primeiro)} em média, ${quandoFoiFeita(antes)}.`];
  if (segundo) {
    const empate = segundo.q.mae - primeiro.q.mae < 0.05 * primeiro.q.mae;
    resumo.push(
      empate ? `${segundo.modelo.nome} praticamente empatou.` : `${segundo.modelo.nome} vem em seguida, com ${erro(segundo)}.`,
    );
  }
  const persistencia = linhas.find((l) => l.modelo.id === 'pers');
  if (persistencia && persistencia.q.mae < primeiro.q.mae)
    resumo.push('Mesmo assim, repetir o valor medido antes teria errado menos.');
  const combinada = linhas.find((l) => l.modelo.id === 'comb' && !l.parcial);
  if (combinada) resumo.push(`A combinada do site errou ${erro(combinada)}.`);
  const fim = eixo.n - 1;
  if (c.dia && !c.chuva && eixo.diaDe(fim) === hoje && !existe(O[fim]) && existe(primeiro.P[fim]))
    resumo.push(`Para hoje, ele prevê ${comUnidade(primeiro.P[fim], c.casas, c.unidade)}${vies ? ', já corrigido' : ''}.`);

  const dias = new Set();
  O.forEach((x, i) => existe(x) && existe(primeiro.P[i]) && dias.add(eixo.diaDe(i)));
  const lista = [...dias];
  let amostra = `${intervalo(lista[0], lista.at(-1))}, ${total} ${c.dia ? plural(total, 'dia comparado', 'dias comparados') : plural(total, 'hora comparada', 'horas comparadas')}`;
  if (doEra5) {
    const parte =
      doEra5 === total
        ? c.dia
          ? 'todos'
          : 'todas'
        : `${doEra5} ${c.dia ? plural(doEra5, 'dele', 'deles') : plural(doEra5, 'dela', 'delas')}`;
    amostra += `, ${parte} com o ERA5 no lugar da estação`;
  }
  const ressalva = [`${amostra}.`];
  if (doEra5 && c.coluna >= COL.radiacao) ressalva.push('Aqui ele favorece os modelos de IA treinados com ele, como o AIFS.');
  if (dias.size < 20) ressalva.push(`Com ${dias.size} ${plural(dias.size, 'dia', 'dias')}, a ordem ainda pode mudar bastante.`);
  if (ausentes.length) ressalva.push(`Sem esse dado para o período: ${ausentes.join(', ')}.`);

  return { titulo, resumo: resumo.join(' '), ressalva: ressalva.join(' ') };
}
