// Aba Validação: controles, ranking, faixas, curvas e tabela.
import { ANTECEDENCIAS, MODELOS, REFERENCIAS, VARIAVEIS, WN3, nomeDoModelo } from './config.js';
import { avaliar, semVies, viesPorHora } from './contas.js';
import { SELECIONADOS } from './cores.js';
import { desenharCurvas } from './curvas.js';
import {
  aEdicao,
  carregarCombinada,
  carregarMedicoes,
  carregarPrevisoes,
  combinadaPorDia,
  comIndiceNovo,
  descartarRepetidas,
  medido,
  medidoPorDia,
  oIndice,
  pontas,
  previsto,
  primeiroDiaComPrevisao,
  temMinhas,
} from './dados.js';
import { endereco, estado, mudar } from './estado.js';
import { desenharFaixas, marcarEscolhidos, repintarFaixas } from './faixas.js';
import { comSinal, existe, media, numero, paraPlanilha, plural } from './numeros.js';
import { $, baixar, copiar, cria, preencherTabela, svg } from './pagina.js';
import { comUnidade, escreverResposta } from './resposta.js';
import {
  MESES,
  deIso,
  diaCurto,
  diaDe,
  hoje,
  horaCurta,
  horaLocal,
  inicioDoDia,
  intervalo,
  iso,
  momento,
  partes,
} from './tempo.js';

/** Dias antes do período: para a persistência e para a correção aprender o viés. */
const FOLGA = 8;
const FOLGA_VIES = 40;
/** Acima disso a curva hora a hora vira um borrão: mostra a média de cada dia. */
const MAX_DIAS_HORARIOS = 45;

let vez = 0; // cada pedido novo cancela os que ainda estavam em curso
let base = null; // o período pronto: eixo, medido, persistência
let aoVivoEm = null; // quando a variável na tela foi buscada direto no Open-Meteo
const buscadas = new Map(); // variável → quando

const corrige = () => estado.vies && !VARIAVEIS[estado.v].chuva;

/* ---------- período ---------- */
export function periodoAtual() {
  const inicio = primeiroDiaComPrevisao();
  const agora = hoje();
  if (estado.periodo === 'datas') {
    const fim = Math.max(agora, oIndice().ate);
    const limitar = (texto) => Math.min(fim, Math.max(inicio, deIso(texto)));
    const [a, b] = [limitar(estado.de), limitar(estado.ate)];
    return a <= b ? { a, b } : { a: b, b: a };
  }
  // conta a partir do último dia medido inteiro e segue até hoje, para mostrar também o que ainda não tem medição
  const ultimo = Math.min(diaDe(pontas()[1]), agora - 1);
  const b = Math.min(agora, ultimo + 60);
  const a = estado.periodo === 'tudo' ? inicio : Math.max(inicio, ultimo - Number(estado.periodo) + 1);
  return { a, b };
}

function criarEixo(c, a, dias) {
  const rotuloDoDia = (d, comSemana) => {
    const p = partes(a + d);
    return comSemana ? `${p.semana} ${p.dia}` : `${p.dia}/${p.mes + 1}`;
  };
  if (c.dia) return { a, dias, n: dias, diaDe: (i) => a + i, titulo: (i) => diaCurto(a + i), fimDoDia: () => true, rotuloDoDia };
  const h0 = inicioDoDia(a);
  return {
    a,
    dias,
    n: dias * 24,
    rotuloDoDia,
    diaDe: (i) => a + Math.floor(i / 24),
    horaDe: (i) => i % 24,
    titulo: (i) => horaCurta(h0 + i),
    fimDoDia: (i) => i % 24 === 23,
  };
}

/* ---------- contas do período, guardadas até algo mudar ---------- */
const chaveDe = ({ a, b }) => [estado.v, a, b, corrige(), estado.era, aEdicao()].join('|');

function preparar({ a, b }) {
  const chave = chaveDe({ a, b });
  if (base?.chave === chave) return base;
  const { v, era } = estado;
  const c = VARIAVEIS[v];
  const dias = b - a + 1;
  const porDia = c.dia ? 1 : 24;
  const folga = corrige() ? FOLGA_VIES : FOLGA;
  const { valores, doEra } = c.dia
    ? medidoPorDia(v, a - folga, dias + folga, era)
    : medido(v, inicioDoDia(a - folga), (dias + folga) * 24, era);
  const pulo = folga * porDia;
  base = {
    chave,
    v,
    c,
    a,
    b,
    dias,
    porDia,
    folga,
    largo: valores,
    O: valores.subarray(pulo),
    doEra: doEra.subarray(pulo),
    eixo: criarEixo(c, a, dias),
    vies: corrige(),
    porAntes: new Map(),
  };
  return base;
}

/** O ranking do período para uma antecedência. */
function rankingEm(B, antes) {
  if (B.porAntes.has(antes)) return B.porAntes.get(antes);
  const pulo = B.folga * B.porDia;
  const previsoes = [];
  for (const modelo of MODELOS) {
    if (!B.vies) {
      const P = previsto(B.v, modelo.id, antes, B.a, B.dias);
      if (P) previsoes.push({ modelo, P });
      continue;
    }
    const cru = previsto(B.v, modelo.id, antes, B.a - B.folga, B.dias + B.folga);
    if (cru)
      previsoes.push({ modelo, P: semVies(cru, B.largo, B.porDia, antes, B.c.limites).subarray(pulo), P0: cru.subarray(pulo) });
  }
  // persistência: o medido no mesmo horário, tantos dias antes quanto a antecedência (ontem, no próprio dia)
  const R = B.largo.subarray(pulo - Math.max(1, antes) * B.porDia, B.largo.length - Math.max(1, antes) * B.porDia);
  const combinada = B.v === 'tmax' || B.v === 'tmin' ? combinadaPorDia(B.v.slice(1), antes, B.a, B.dias) : null;
  const r = { ...avaliar({ c: B.c, O: B.O, R, previsoes, combinada }), previsoes, combinada };
  B.porAntes.set(antes, r);
  return r;
}

/* ---------- carga ---------- */
function carregar({ a, b }) {
  const { api } = VARIAVEIS[estado.v];
  const folga = corrige() ? FOLGA_VIES : 0;
  return comIndiceNovo(() =>
    Promise.all([
      carregarMedicoes(a - Math.max(folga, FOLGA), b + 1),
      carregarPrevisoes(api, a - folga, b + 1, estado.antes),
      estado.v === 'tmax' || estado.v === 'tmin' ? carregarCombinada() : null,
    ]),
  );
}

/** Refaz a aba com as escolhas atuais. Enquanto carrega, a resposta anterior fica na tela, esmaecida. */
export async function atualizar() {
  const minha = ++vez;
  const vista = $('v-validacao');
  const periodo = periodoAtual();
  mostrarControles(periodo);
  vista.setAttribute('aria-busy', 'true');
  try {
    await carregar(periodo);
  } catch (e) {
    if (minha !== vez) return;
    vista.removeAttribute('aria-busy');
    avisar(
      'Não consegui carregar os dados',
      semRede(e) ? 'Parece que você está sem internet, e este período ainda não foi aberto neste aparelho.' : e.message,
      [['Tentar de novo', atualizar, true]],
    );
    $('titulo').textContent = 'Previsão contra medição na A735';
    return;
  }
  if (minha !== vez) return;
  if (temMinhas()) descartarRepetidas();
  vista.removeAttribute('aria-busy');
  desenhar(preparar(periodo));
  mostrarSituacao();
}
const semRede = (e) => e instanceof TypeError || !navigator.onLine;

/* ---------- controles ---------- */
function mostrarControles({ a, b }) {
  $('variavel').value = estado.v;
  $('periodo').value = estado.periodo;
  $('datas').classList.toggle('aberto', estado.periodo === 'datas');
  $('de').value = iso(a);
  $('ate').value = iso(b);
  for (const id of ['de', 'ate']) {
    $(id).min = iso(primeiroDiaComPrevisao());
    $(id).max = iso(Math.max(hoje(), oIndice().ate));
  }
  $('antecedencia').querySelector(`[value="${estado.antes}"]`).checked = true;
  const { chuva } = VARIAVEIS[estado.v];
  $('vies').checked = estado.vies && !chuva;
  $('vies').disabled = Boolean(chuva);
  $('vies').parentNode.title = chuva ? 'A correção não funciona para a chuva: quase todos os dias são zero.' : '';
  $('era').checked = estado.era;
}

function mostrarSituacao(texto) {
  const i = oIndice();
  const linhas = texto
    ? [texto]
    : [
        aoVivoEm
          ? `Previsões buscadas no Open-Meteo em ${momento(aoVivoEm)}`
          : `Previsões coletadas em ${momento(i.coletadoEm || i.geradoEm)}`,
        `Última medição: ${horaCurta(pontas()[1])}`,
        ...(estado.era && i.eraAte ? [`ERA5 até ${diaCurto(diaDe(i.eraAte + 1) - 1)}`] : []),
        ...(temMinhas() ? ['Com medições importadas só neste navegador'] : []),
      ];
  $('situacao').textContent = linhas.join('\n');
}

/* ---------- desenho ---------- */
function avisar(titulo, texto, botoes = []) {
  $('aviso').hidden = false;
  $('resultado').hidden = true;
  $('aviso-t').textContent = titulo;
  $('aviso-p').textContent = texto;
  $('aviso-b').replaceChildren(
    ...botoes.map(([nome, acao, forte]) =>
      cria('button', { type: 'button', className: `botao${forte ? ' forte' : ''}`, onclick: acao }, nome),
    ),
  );
  $('resumo').textContent = $('ressalva').textContent = '';
}

const escolher = (novo) => {
  mudar(novo);
  return atualizar();
};

/** Por que não há ranking, com um botão que leva a algo útil. Devolve se avisou. */
function semRanking(B, ranking) {
  const { c } = B;
  const temMedida = B.O.some(existe);
  if (!temMedida && B.a < hoje()) {
    const ultima = oIndice().ultimas[c.coluna];
    const desde = ultima ? ` O último valor que o site tem dela é de ${intervalo(diaDe(ultima), diaDe(ultima))}.` : '';
    $('titulo').textContent = `Sem medição para ${c.artigo}`;
    avisar(
      'A estação não registrou essa variável',
      `A coluna está vazia nas leituras deste período.${desde} Escolha outro período ou complete com o ERA5.`,
      estado.era ? [] : [['Completar com ERA5', () => escolher({ era: true }), true]],
    );
    return true;
  }
  if (!ranking.previsoes.length) {
    $('titulo').textContent = `Previsões para ${c.artigo}`;
    avisar(
      'Nenhuma previsão guardada para estas escolhas',
      `O Open-Meteo não tem ${c.artigo} com ${estado.antes || 'essa'} ${plural(estado.antes || 1, 'dia', 'dias')} de antecedência neste período.`,
      estado.antes
        ? [['Ver as previsões do próprio dia', () => escolher({ antes: 0 }), true]]
        : [['Ver os últimos 15 dias', () => escolher({ periodo: '15' }), true]],
    );
    return true;
  }
  if (temMedida && !ranking.linhas.length) {
    $('titulo').textContent = `Previsões para ${c.artigo}`;
    if (B.vies)
      avisar(
        'Ainda não dá para corrigir o viés neste período',
        'A correção aprende com os 30 dias anteriores e precisa de pelo menos 7 deles com medição. Escolha um período mais recente ou desligue a correção.',
        [['Desligar a correção', () => escolher({ vies: false }), true]],
      );
    else
      avisar('Previsões e medições não se encontram neste período', 'Nenhum horário tem os dois. Escolha um período maior.', [
        ['Ver os últimos 15 dias', () => escolher({ periodo: '15' }), true],
      ]);
    return true;
  }
  return false;
}

/** Dias que ainda não chegaram: não há erro para medir, mas dá para ver o que cada modelo prevê. */
function linhasDoFuturo({ previsoes, combinada }) {
  const semErro = { mae: NaN, vies: NaN };
  const linhas = previsoes.filter((p) => p.P.some(existe)).map((p) => ({ modelo: p.modelo, P: p.P, parcial: false, q: semErro }));
  if (combinada?.some(existe)) linhas.unshift({ modelo: REFERENCIAS.comb, P: combinada, parcial: false, q: semErro });
  return linhas;
}

let linhas = [];
function desenhar(B) {
  const ranking = rankingEm(B, estado.antes);
  if (semRanking(B, ranking)) return;
  $('aviso').hidden = true;
  $('resultado').hidden = false;
  const { c, O, doEra, eixo } = B;
  const futuro = !O.some(existe);
  linhas = futuro ? linhasDoFuturo(ranking) : ranking.linhas;
  escolherPadrao(futuro);

  if (futuro) {
    $('titulo').textContent = `O que os modelos preveem para ${c.artigo}`;
    $('resumo').textContent = `${intervalo(B.a, B.b)}. Esses dias ainda não foram medidos, então não há erro para comparar.`;
    const ressalva = c.dia ? [] : ['Os valores estão nas curvas abaixo.'];
    if (estado.antes && B.b > hoje() + estado.antes)
      ressalva.push('Nos dias mais distantes que a antecedência escolhida, vale a previsão mais recente.');
    $('ressalva').textContent = ressalva.join(' ');
  } else {
    const ausentes = MODELOS.filter((m) => m.id !== WN3 && !linhas.some((l) => l.modelo.id === m.id)).map((m) => m.nome);
    const r = escreverResposta({
      c,
      antes: estado.antes,
      vies: B.vies,
      linhas,
      indices: ranking.indices,
      O,
      doEra,
      eixo,
      hoje: hoje(),
      ausentes,
    });
    for (const id of ['titulo', 'resumo', 'ressalva']) $(id).textContent = r[id];
  }
  const semWN3 = !linhas.some((l) => l.modelo.id === WN3);
  desenharFaixas({
    c,
    eixo,
    O,
    doEra,
    linhas,
    escolhidos: estado.escolhidos,
    aoEscolher: alternar,
    ausente: semWN3 && { nome: nomeDoModelo(WN3), origem: 'Google, IA', porque: porqueFaltaWN3(B) },
  });
  for (const id of ['mo-antes', 'mo-hora', 'mo-tabela']) $(id).hidden = futuro;
  desenharSerie(B);
  if (futuro) {
    $('mo-situacoes').hidden = true;
    return;
  }
  $('mo-hora').hidden = Boolean(c.dia);
  desenharHoras(B);
  desenharSituacoes(B, ranking);
  desenharTabela(B);
  desenharAntecedencias();
}

function porqueFaltaWN3({ c, vies }) {
  if (c.api === 'wind_gusts_10m') return 'O Open-Meteo não oferece rajada para este modelo.';
  const { antes } = estado;
  if (vies && !antes) return 'A correção precisa de pelo menos 7 dias dele com medição antes do período.';
  const inicio = oIndice().inicioWN3[antes];
  if (!inicio) return 'Ainda sem previsões guardadas com essa antecedência. Veja na opção "No dia".';
  // na conta por dia, o primeiro dia só vale se começou cedo
  const dia = c.dia ? diaDe(inicio + (horaLocal(inicio) > 2 ? 24 : 0)) : diaDe(inicio);
  const quando = `${diaCurto(dia)}${c.dia ? '' : `, ${horaLocal(inicio)}h`}`;
  return antes
    ? `Com ${antes} ${plural(antes, 'dia', 'dias')} de antecedência, os dados começam em ${quando}. Entra no ranking quando houver medição.`
    : `As previsões dele começam em ${quando}.`;
}

/* ---------- modelos escolhidos para as curvas ---------- */
/** Sem escolha que sirva, entram os três primeiros do ranking. O WeatherNext 3 sempre tem lugar, por ser o mais novo. */
function escolherPadrao() {
  const naTela = (id) => linhas.some((l) => l.modelo.id === id);
  if (estado.escolhidos?.some(naTela)) return;
  const melhores = linhas.filter((l) => !l.parcial && (!l.modelo.referencia || l.modelo.id === 'comb')).map((l) => l.modelo.id);
  const tres = melhores.filter((id) => id !== 'comb').slice(0, 3);
  if (!tres.includes(WN3) && melhores.includes(WN3)) tres[2] = WN3;
  estado.escolhidos = SELECIONADOS.map((_, i) => tres[i] ?? null);
}
function alternar(id) {
  const lista = [...estado.escolhidos];
  const i = lista.indexOf(id);
  if (i >= 0) lista[i] = null;
  else {
    // um lugar vago ou o de um modelo que não aparece neste período
    const vago = lista.findIndex((x) => !linhas.some((l) => l.modelo.id === x));
    if (vago < 0) return; // as oito cores estão em uso
    lista[vago] = id;
  }
  trocarEscolhidos(lista);
}
function trocarEscolhidos(lista) {
  mudar({ escolhidos: lista });
  marcarEscolhidos(estado.escolhidos);
  desenharSerie(base);
  if ($('mo-antes').hidden) return;
  desenharHoras(base);
  desenharAntecedencias();
}
const naCurva = () =>
  estado.escolhidos
    .map((id, k) => ({ id, cor: SELECIONADOS[k], linha: linhas.find((l) => l.modelo.id === id) }))
    .filter((x) => x.linha);

/* ---------- curvas ---------- */
/** Datas que cabem no eixo. Em períodos longos, o nome do mês e o ano. */
function datasDoEixo({ a, dias }, largura, porPonto) {
  const cabem = Math.max(2, Math.floor((largura - 54) / 58));
  const passo = Math.max(1, Math.ceil(dias / cabem));
  const lista = [];
  if (dias > 200) {
    const meses = Math.ceil(dias / 30.4 / cabem);
    for (let d = 0; d < dias; d++) {
      const p = partes(a + d);
      if (p.dia === 1 && (p.ano * 12 + p.mes) % meses === 0)
        lista.push({ i: d, texto: `${MESES[p.mes].slice(0, 3)}/${String(p.ano).slice(2)}` });
    }
    return lista;
  }
  for (let d = 0; d < dias; d += passo) {
    const p = partes(a + d);
    if (porPonto === 1 || (d / dias) * (largura - 54) < largura - 90)
      lista.push({ i: d * porPonto, texto: `${p.dia}/${p.mes + 1}`, linha: porPonto > 1 });
  }
  return lista;
}

/** Os modelos nas curvas, cada um com o botão de tirar, e a lista para pôr mais. */
function desenharEscolhas(escolhidos) {
  const fora = linhas.filter((l) => !escolhidos.some((x) => x.id === l.modelo.id));
  const cheio = escolhidos.length >= SELECIONADOS.length;
  const lista = $('serie-mais');
  lista.disabled = cheio || !fora.length;
  lista.replaceChildren(
    cria('option', { value: '' }, cheio ? `Máximo de ${SELECIONADOS.length} modelos` : 'Adicionar modelo'),
    ...fora.map((l) => cria('option', { value: l.modelo.id }, l.modelo.nome)),
  );
  $('serie-menos').hidden = escolhidos.length <= 3;
}
$('serie-mais').onchange = ({ target }) => target.value && alternar(target.value);
$('serie-menos').onclick = () => {
  estado.escolhidos = null;
  escolherPadrao();
  trocarEscolhidos(estado.escolhidos);
};

function desenharSerie(B) {
  const { c, O, doEra, eixo, dias } = B;
  const resumir = !c.dia && dias > MAX_DIAS_HORARIOS;
  const porDia = (serie) => {
    if (!resumir) return serie;
    return Array.from({ length: dias }, (_, d) => {
      const horas = serie.subarray(d * 24, d * 24 + 24).filter(existe);
      return horas.length >= 20 ? media(horas) : NaN;
    });
  };
  const era = resumir
    ? Array.from({ length: dias }, (_, d) => doEra.subarray(d * 24, d * 24 + 24).reduce((s, x) => s + x, 0) > 4)
    : doEra;
  const medidos = porDia(O);
  const temEra = doEra.some((x, i) => x && existe(O[i]));
  const temMedido = medidos.some((x, i) => existe(x) && !era[i]);
  const pontos = (c.dia || resumir) && dias <= MAX_DIAS_HORARIOS;
  const grossura = dias > MAX_DIAS_HORARIOS ? 2 : 2.75;
  const escolhidos = naCurva();
  const series = [
    ...escolhidos.map(({ linha, cor }) => ({ nome: linha.modelo.nome, valores: porDia(linha.P), cor, pontos })),
    ...(temEra
      ? [
          {
            nome: 'ERA5 ajustado',
            valores: Array.from(medidos, (x, i) => (era[i] ? x : NaN)),
            cor: 'var(--suave)',
            tracejada: true,
            grossura,
            pontos,
          },
        ]
      : []),
    ...(temMedido
      ? [{ nome: 'Medido', valores: Array.from(medidos, (x, i) => (era[i] ? NaN : x)), cor: 'var(--tinta)', grossura, pontos }]
      : []),
  ];
  $('serie-t').textContent = temMedido || temEra ? `Previsto e medido${resumir ? ', média do dia' : ''}` : 'O que cada um prevê';
  const chave = (nome, cor, tracejada) => cria('span', {}, cria('i', { className: tracejada ? 'tracejada' : '', cor }), nome);
  $('serie-c').replaceChildren(
    ...(temMedido ? [chave('Medido', 'var(--tinta)')] : []),
    ...(temEra ? [chave('ERA5 ajustado', 'var(--suave)', true)] : []),
    ...escolhidos.map(({ id, linha, cor }) => {
      const b = cria('button', { type: 'button', title: 'Tirar das curvas' }, cria('i', { cor }), linha.modelo.nome);
      b.onclick = () => alternar(id);
      return b;
    }),
  );
  desenharEscolhas(escolhidos);
  const alvo = $('serie');
  const porPonto = c.dia || resumir ? 1 : 24;
  desenharCurvas(alvo, {
    n: porPonto === 1 ? dias : eixo.n,
    series,
    rotulos: datasDoEixo(B, alvo.clientWidth, porPonto),
    unidade: c.unidade,
    casas: c.casas,
    centrado: porPonto === 1,
    titulo: (i) => (resumir ? diaCurto(B.a + i) : eixo.titulo(i)),
    descricao: `${c.nome} de ${intervalo(B.a, B.b)}: ${series.map((s) => s.nome).join(', ')}.`,
  });
}

function desenharHoras({ c, O, eixo }) {
  if (c.dia) return;
  desenharCurvas($('hora'), {
    n: 24,
    sinal: true,
    unidade: c.unidade,
    casas: c.casas,
    titulo: (h) => `${h}h`,
    rotulos: [0, 3, 6, 9, 12, 15, 18, 21].map((i) => ({ i, texto: `${i}h` })),
    series: naCurva().map(({ linha, cor }) => ({
      nome: linha.modelo.nome,
      cor,
      grossura: 2.5,
      valores: viesPorHora(linha.P, O, eixo.horaDe),
    })),
    descricao: 'Viés médio de cada modelo por hora do dia.',
  });
}

/* ---------- erro por antecedência: só quando aparece na tela, porque pede bem mais dados ---------- */
let antesNaTela = false;
const ceder = () => (globalThis.scheduler?.yield ? scheduler.yield() : new Promise((r) => setTimeout(r)));

async function desenharAntecedencias() {
  if (!antesNaTela || !base || $('mo-antes').hidden) return;
  const B = base;
  const minha = vez;
  const alvo = $('antes');
  const mudou = () => minha !== vez || base !== B;
  const recado = (texto) => alvo.replaceChildren(svg('text', { x: 0, y: 30 }, texto));
  if (!B.completo) {
    if (alvo.dataset.de !== B.chave) recado('Carregando as outras antecedências…');
    try {
      const folga = B.vies ? B.folga : 0;
      await comIndiceNovo(() => Promise.all(ANTECEDENCIAS.map((l) => carregarPrevisoes(B.c.api, B.a - folga, B.b + 1, l))));
    } catch (e) {
      if (!mudou()) recado(semRede(e) ? 'Sem internet para carregar as outras antecedências.' : e.message);
      return;
    }
    if (mudou()) return;
    if (chaveDe(B) !== B.chave) return atualizar(); // o índice foi trocado no meio do caminho
    // uma antecedência por vez, para a página não travar em aparelho lento
    for (const l of ANTECEDENCIAS) {
      rankingEm(B, l);
      await ceder();
      if (mudou()) return;
    }
    B.completo = true;
  }
  alvo.dataset.de = B.chave;

  const rankings = ANTECEDENCIAS.map((l) => rankingEm(B, l));
  // com poucas horas de amostra o erro engana: o ponto só aparece com pelo menos metade da amostra comum
  const erroDe = (id, r) => {
    const l = r.linhas.find((x) => x.modelo.id === id);
    return l && !(l.parcial && l.q.n < r.indices.length / 2) ? l.q.mae : NaN;
  };
  const serieDe = (id) => rankings.map((r) => erroDe(id, r));
  const todos = [...new Set(rankings.flatMap((r) => r.linhas.map((l) => l.modelo.id)))];
  const escolhidos = estado.escolhidos.map((id, k) => ({ id, cor: SELECIONADOS[k] })).filter((x) => todos.includes(x.id));
  const fundo = todos.filter((id) => id !== 'pers' && !escolhidos.some((x) => x.id === id));
  desenharCurvas(alvo, {
    n: ANTECEDENCIAS.length,
    centrado: true,
    desdeZero: true,
    unidade: B.c.unidade,
    casas: 2,
    rotulos: ANTECEDENCIAS.map((l) => ({ i: l, texto: String(l) })),
    titulo: (i) => (i ? `${i} ${plural(i, 'dia', 'dias')} antes` : 'No próprio dia'),
    series: [
      ...fundo.map((id) => ({ valores: serieDe(id), cor: 'var(--suave)', grossura: 1.25, opaca: 0.5, ligada: true })),
      { nome: 'Persistência', valores: serieDe('pers'), cor: 'var(--suave)', tracejada: true, ligada: true },
      ...escolhidos.map(({ id, cor }) => ({
        nome: nomeDoModelo(id),
        valores: serieDe(id),
        cor,
        grossura: 2.5,
        pontos: true,
        ligada: true,
      })),
    ].filter((s) => s.valores.some(existe)),
    descricao: 'Erro médio por dias de antecedência.',
  });
  const curtos = escolhidos
    .filter(({ id }) => rankings.some((r) => r.linhas.some((l) => l.modelo.id === id && !existe(erroDe(id, r)))))
    .map(({ id }) => nomeDoModelo(id));
  $('antes-n').hidden = !curtos.length;
  $('antes-n').textContent =
    `${curtos.join(' e ')} ainda ${curtos.length > 1 ? 'têm' : 'tem'} poucas horas em algumas antecedências. Esses pontos ficam de fora até a amostra crescer.`;
}

/* ---------- por situação do tempo ---------- */
function situacoesDe({ v, O, a, dias, largo, folga }) {
  const maxima = v === 'tmax';
  const nome = maxima ? 'a máxima' : 'a mínima';
  const mudanca = (i) => O[i] - largo[folga + i - 1]; // contra a véspera; sem véspera medida, NaN
  const chuva = medidoPorDia('ch', a, dias, estado.era).valores;
  return [
    { titulo: 'Caiu 4\u00a0°C+', frase: `Quando ${nome} cai 4 °C ou mais de um dia para o outro`, vale: (i) => mudanca(i) <= -4 },
    { titulo: 'Subiu 4\u00a0°C+', frase: `Quando ${nome} sobe 4 °C ou mais`, vale: (i) => mudanca(i) >= 4 },
    maxima
      ? { titulo: '36\u00a0°C ou\u00a0mais', frase: 'Nos dias de 36 °C ou mais', vale: (i) => O[i] >= 36 }
      : { titulo: '10\u00a0°C ou\u00a0menos', frase: 'Nas madrugadas de 10 °C ou menos', vale: (i) => O[i] <= 10 },
    { titulo: 'Com chuva', frase: 'Nos dias de chuva', vale: (i) => chuva[i] >= 1 },
  ];
}
const MIN_DIAS_SITUACAO = 8;

function desenharSituacoes(B, { indices }) {
  const temTabela = B.v === 'tmax' || B.v === 'tmin';
  $('mo-situacoes').hidden = !temTabela;
  if (!temTabela) return;
  const situacoes = situacoesDe(B).map((s) => ({ ...s, dias: indices.filter(s.vale) }));
  const modelos = linhas
    .filter((l) => l.modelo.id !== 'pers' && !l.parcial)
    .map((l) => ({
      modelo: l.modelo,
      erros: situacoes.map(({ dias }) => {
        const e = dias.filter((i) => existe(l.P[i])).map((i) => Math.abs(l.P[i] - B.O[i]));
        return e.length >= MIN_DIAS_SITUACAO && e.length > 0.8 * dias.length ? media(e) : NaN;
      }),
    }));
  const melhores = situacoes.map((_, k) =>
    Math.min(...modelos.filter((m) => !m.modelo.referencia && existe(m.erros[k])).map((m) => m.erros[k])),
  );
  const k = melhores.findIndex(Number.isFinite);
  $('sit').parentNode.hidden = k < 0;
  $('sit-ano').hidden = k >= 0 || estado.periodo === '365';
  if (k < 0) {
    $('sit-p').textContent = `Há menos de ${MIN_DIAS_SITUACAO} dias de cada situação neste período, pouco para comparar.`;
    return;
  }
  const ordem = modelos.filter((m) => !m.modelo.referencia && existe(m.erros[k])).sort((x, y) => x.erros[k] - y.erros[k]);
  const dizer = (m) => comUnidade(m.erros[k], 1, '°C');
  $('sit-p').textContent =
    `Erro médio em °C. ${situacoes[k].frase}, ${ordem[0].modelo.nome} é quem menos erra (${dizer(ordem[0])}) e ${ordem.at(-1).modelo.nome}, quem mais erra (${dizer(ordem.at(-1))}).`;
  preencherTabela(
    $('sit'),
    ['Modelo', ...situacoes.map((s) => `${s.titulo}, ${s.dias.length}\u00a0${plural(s.dias.length, 'dia', 'dias')}`)],
    modelos.map((m) => ({
      classe: m.modelo.referencia ? 'referencia' : '',
      celulas: [
        m.modelo.nome,
        ...m.erros.map((x, i) => ({ texto: numero(x, 1), classe: !m.modelo.referencia && x === melhores[i] ? 'melhor' : '' })),
      ],
    })),
  );
}

/* ---------- tabela ---------- */
const MENOR = 1; // quanto menor, melhor
const MAIOR = -1;
const PERTO_DE_ZERO = 0;
const porcento = (x) => (existe(x) ? `${numero(x, 0)}%` : '–');
const colunas = (c) => [
  { id: 'mae', titulo: `Erro médio (${c.unidade})`, melhor: MENOR, ver: (q) => numero(q.mae, 2) },
  { id: 'rmse', titulo: 'RMSE', melhor: MENOR, ver: (q) => numero(q.rmse, 2) },
  { id: 'vies', titulo: 'Viés', melhor: PERTO_DE_ZERO, ver: (q) => comSinal(q.vies, 2) },
  { id: 'r', titulo: 'Correlação', melhor: MAIOR, ver: (q) => numero(q.r, 2) },
  { id: 'hit', titulo: `Acerto ±${c.tolerancia} ${c.unidade}`, melhor: MAIOR, ver: (q) => porcento(q.hit) },
  ...(c.chuva
    ? [
        { id: 'pod', titulo: 'Chuva detectada', melhor: MAIOR, ver: (q) => porcento(q.pod) },
        { id: 'far', titulo: 'Alarme falso', melhor: MENOR, ver: (q) => porcento(q.far) },
      ]
    : []),
  {
    id: 'ganho',
    titulo: 'Ganho sobre persistência',
    melhor: MAIOR,
    ver: (q) => (existe(q.ganho) ? `${comSinal(q.ganho, 0)}%` : '–'),
  },
  { id: 'pior', titulo: 'Pior erro', melhor: PERTO_DE_ZERO, ver: (q) => comSinal(q.pior, c.casas) },
  { id: 'n', titulo: c.dia ? 'Dias' : 'Horas', melhor: MAIOR, ver: (q) => numero(q.n, 0), semDestaque: true },
];

function desenharTabela({ c }) {
  const cols = colunas(c);
  const ordem = cols.find((x) => x.id === estado.ordem) || cols[0];
  /** Quanto menor, melhor, seja qual for a métrica. */
  const nota = (col, q) => {
    const x = q[col.id];
    if (!existe(x)) return Infinity;
    return col.melhor === PERTO_DE_ZERO ? Math.abs(x) : col.melhor * x;
  };
  const disputam = linhas.filter((l) => !l.modelo.referencia && !l.parcial);
  const melhor = Object.fromEntries(cols.map((col) => [col.id, Math.min(...disputam.map((l) => nota(col, l.q)))]));
  const cabecalho = (col) => {
    const b = cria('button', { type: 'button' }, col.titulo);
    b.dataset.id = col.id;
    b.onclick = () => {
      mudar({ ordem: col.id });
      desenharTabela(base);
    };
    return b;
  };
  const focado = document.activeElement?.closest?.('#tab button')?.dataset.id;
  preencherTabela(
    $('tab'),
    ['Modelo', ...cols.map(cabecalho)],
    [...linhas]
      .sort((x, y) => x.parcial - y.parcial || nota(ordem, x.q) - nota(ordem, y.q))
      .map((l) => ({
        classe: l.modelo.referencia ? 'referencia' : '',
        celulas: [
          l.modelo.nome + (l.parcial ? ' (parcial)' : ''),
          ...cols.map((col) => {
            const n = nota(col, l.q);
            const destaca = !col.semDestaque && !l.modelo.referencia && !l.parcial && Number.isFinite(n) && n === melhor[col.id];
            return { texto: col.ver(l.q), classe: destaca ? 'melhor' : '' };
          }),
        ],
      })),
  );
  const atual = $('tab').querySelector(`button[data-id="${ordem.id}"]`);
  atual.parentNode.setAttribute('aria-sort', ordem.melhor === MAIOR ? 'descending' : 'ascending');
  if (focado) $('tab').querySelector(`button[data-id="${focado}"]`)?.focus({ preventScroll: true });
}

/** Para colar numa planilha: vírgula decimal, menos comum e vazio no lugar do traço. */
const tabelaEmTexto = () =>
  [...$('tab').rows]
    .map((r) => [...r.cells].map((c) => c.textContent.replace(/−/g, '-').replace(/^–$/, '').replace(/^\+/, '')).join('\t'))
    .join('\n');

function paresEmCsv() {
  const { c, O, doEra, eixo } = base;
  const temEra = doEra.some((x, i) => x && existe(O[i]));
  const quando = (i) => (c.dia ? iso(eixo.diaDe(i)) : `${iso(eixo.diaDe(i))} ${String(i % 24).padStart(2, '0')}:00`);
  const fonte = (i) => (existe(O[i]) ? (doEra[i] ? 'ERA5 ajustado' : 'A735') : '');
  const cabecalho = ['data', `medido (${c.unidade})`, ...(temEra ? ['fonte'] : []), ...linhas.map((l) => l.modelo.nome)];
  const corpo = Array.from(O, (x, i) => [
    quando(i),
    paraPlanilha(x),
    ...(temEra ? [fonte(i)] : []),
    ...linhas.map((l) => paraPlanilha(l.P[i])),
  ]);
  return [cabecalho, ...corpo].map((l) => l.join(';')).join('\r\n');
}

/* ---------- busca direta ---------- */
/** Sem ninguém pedir, a mesma variável não é buscada de novo antes disso. */
const REPETIR_SOZINHA = 36e5;
/** @param {boolean} pedida pela pessoa; a automática, quando o robô se atrasa, não mostra erro */
export async function buscarAgora(pedida) {
  const { v } = estado;
  if (!pedida && Date.now() - (buscadas.get(v) || 0) < REPETIR_SOZINHA) return;
  buscadas.set(v, Date.now());
  const { buscarAoVivo } = await import('./aovivo.js');
  $('atualizar').disabled = true;
  $('progresso').hidden = false;
  const andar = (feitos, total) => {
    Object.assign($('progresso'), { max: total, value: feitos });
    mostrarSituacao(`Buscando no Open-Meteo: ${feitos} de ${total} modelos`);
  };
  andar(0, MODELOS.length);
  const { feitos, medidas, motivo } = await buscarAoVivo(v, andar);
  $('atualizar').disabled = false;
  $('progresso').hidden = true;
  if (feitos) aoVivoEm = Date.now();
  if ((feitos || medidas) && v === estado.v) await atualizar();
  else mostrarSituacao();
  if (!pedida || !motivo) return;
  const explica =
    {
      rede: 'Sem conexão com o Open-Meteo agora.',
      pausa: 'O Open-Meteo pediu uma pausa por excesso de consultas. Tente de novo em um minuto.',
    }[motivo] || motivo;
  $('situacao').textContent +=
    `\n${explica} ${feitos ? 'Alguns modelos ficaram com o que o robô guardou.' : 'Valem as previsões que o robô guardou.'}`;
}
/** Chegaram dados novos do robô: a busca direta anterior perde a validade. */
export const esquecerBusca = () => (aoVivoEm = null);

/* ---------- eventos ---------- */
export function redesenhar() {
  if (!base || $('resultado').hidden) return;
  repintarFaixas();
  desenharSerie(base);
  if ($('mo-antes').hidden) return;
  desenharHoras(base);
  desenharAntecedencias();
}

export function iniciarValidacao() {
  $('variavel').append(...Object.entries(VARIAVEIS).map(([v, c]) => cria('option', { value: v }, c.nome)));
  $('antecedencia').append(
    ...ANTECEDENCIAS.map((l) =>
      cria(
        'label',
        {},
        cria('input', {
          type: 'radio',
          name: 'antes',
          value: l,
          'aria-label': l ? `${l} ${plural(l, 'dia', 'dias')} antes` : 'No dia',
        }),
        cria('span', {}, l ? String(l) : 'No dia'),
      ),
    ),
  );
  $('variavel').onchange = (e) => {
    aoVivoEm = null; // a busca direta traz uma variável por vez
    escolher({ v: e.target.value });
  };
  $('antecedencia').onchange = (e) => escolher({ antes: Number(e.target.value) });
  $('periodo').onchange = (e) =>
    escolher({ periodo: e.target.value, ...(e.target.value === 'datas' && { de: $('de').value, ate: $('ate').value }) });
  const aoEscolherData = (mudou, outra) => {
    if (!mudou.value) return;
    // uma data inicial depois da final leva a final junto, em vez de trocar as duas de lugar
    const fora = mudou.id === 'de' ? mudou.value > outra.value : mudou.value < outra.value;
    if (fora || !outra.value) outra.value = mudou.value;
    escolher({ periodo: 'datas', de: $('de').value, ate: $('ate').value });
  };
  $('de').onchange = () => aoEscolherData($('de'), $('ate'));
  $('ate').onchange = () => aoEscolherData($('ate'), $('de'));
  $('vies').onchange = (e) => escolher({ vies: e.target.checked });
  $('era').onchange = (e) => escolher({ era: e.target.checked });
  $('sit-ano').onclick = () => escolher({ periodo: '365' });
  $('atualizar').onclick = () => buscarAgora(true);
  $('copiar-tabela').onclick = (e) => copiar(e.target, tabelaEmTexto());
  $('copiar-link').onclick = (e) => copiar(e.target, location.href.split('#')[0] + endereco());
  $('baixar-pares').onclick = () => baixar(`a735-${base.v}-${estado.antes}d-${iso(base.a)}-a-${iso(base.b)}.csv`, paresEmCsv());
  new IntersectionObserver(
    ([e]) => {
      antesNaTela = e.isIntersecting;
      desenharAntecedencias();
    },
    { rootMargin: '300px' },
  ).observe($('antes')); // fechado no módulo, o gráfico não conta como visível
}

/** Para conferir as contas de fora da página. */
export const conferir = { periodo: periodoAtual, ranking: (antes) => rankingEm(base, antes), linhas: () => linhas };
