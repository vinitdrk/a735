// Aba Previsão: a máxima e a mínima dos próximos dias, combinando os modelos.
import { buscarLeituras } from './aovivo.js';
import { arredondarChance, escreverAviso } from './avisos.js';
import { ANTECEDENCIAS, nomeDoModelo } from './config.js';
import { carregarClimatologia, carregarPrevisao, leiturasRecentes, oIndice } from './dados.js';
import { ligarDica } from './dica.js';
import { comMedicoes, leituraDoDia } from './dodia.js';
import { comSinal, existe, extremos, numero, plural } from './numeros.js';
import { estadoDe, guardarEstado } from './modulos.js';
import { $, baixar, cria, preencherTabela, responder } from './pagina.js';
import { MESES, deIso, diaCurto, diaDe, hoje, horaAgora, horaLocal, inicioDoDia, iso, momento, partes } from './tempo.js';

let previsao = null;
let normal = null; // por mês: [máxima, mínima]

export async function abrir() {
  if (!oIndice().arquivos.previsao) {
    $('pv-p').textContent = 'O robô ainda não publicou uma previsão. Volte daqui a algumas horas.';
    return;
  }
  const [p, clima] = await Promise.all([carregarPrevisao(), carregarClimatologia().catch(() => null)]);
  previsao = p;
  normal = clima && (clima.completa || clima.medida).normal;
  desenhar();
  await lerEstacao().catch(() => {}); // sem ela, vale o que o robô já tinha medido
}

/* ---------- hoje, com o que a estação já mediu ---------- */
const LER_A_CADA = 10 * 6e4;
let lidaEm = 0;
const emUso = (leituras) =>
  leituras.flatMap(([hora, valores]) => {
    const dia = diaDe(hora - 1);
    const leitura = leituraDoDia(valores);
    return leitura ? { dia, h: hora - inicioDoDia(dia), leitura } : [];
  });
/** Leituras que chegaram depois da última vez que o robô rodou: { dia, h, leitura }. Começa pelas que este navegador já tinha. */
let novas = emUso(leiturasRecentes());

async function lerEstacao() {
  if (!previsao.dodia || !navigator.onLine || Date.now() - lidaEm < LER_A_CADA) return;
  lidaEm = Date.now();
  const chegaram = emUso(await buscarLeituras());
  if (!chegaram.length) return;
  novas = chegaram;
  desenhar();
}

/**
 * Os dias que ainda interessam: a última coleta pode ser de ontem. k é a antecedência em relação a ela.
 * O de hoje vem corrigido pelas medições até a hora p.ate. comNovas: usar também as que o robô ainda não tinha.
 */
function diasAFrente(comNovas = true) {
  const agora = hoje();
  const dias = previsao.prox.map((p, k) => ({ ...p, k, d: deIso(p.dia) })).filter((p) => p.d >= agora && p.max && p.min);
  const [p] = dias;
  if (p?.k !== 0 || p.d !== agora || !previsao.dodia) return dias;
  const horas = [...previsao.dodia.horas];
  if (comNovas) for (const { dia, h, leitura } of novas) if (dia === agora) horas[h] = leitura;
  const medidas = comMedicoes({ ...previsao.dodia, horas }, { max: p.max.v, min: p.min.v });
  if (!medidas?.max && !medidas?.min) return dias;
  const corrigido = (v) => ({ ...p[v], ...medidas[v], correcao: medidas[v] ? medidas[v].v - p[v].v : null });
  return [{ ...p, ate: medidas.ate, max: corrigido('max'), min: corrigido('min') }, ...dias.slice(1)];
}

/** Faixa em que caem 8 de cada 10 dias. */
const margem = (v, p) => p[v].faixa ?? null;
const normalDe = (p) => normal?.[partes(p.d).mes];

function nomeDoDia(d) {
  const falta = d - hoje();
  return ['Hoje', 'Amanhã'][falta] ?? diaCurto(d).split('/')[0];
}
const graus = (x) => `${numero(x, 0)}\u00a0°C`;

function desenhar() {
  const dias = diasAFrente();
  $('pv-corpo').hidden = !dias.length;
  if (!dias.length) {
    $('pv-t').textContent = 'A previsão está desatualizada';
    $('pv-p').textContent = `O robô coletou pela última vez em ${momento(previsao.em)}.`;
    return;
  }
  escreverManchete(dias);
  desenharAvisos(dias);
  $('pv-dias').replaceChildren(...linhasDosDias(dias));
  desenharLonge(dias);
  desenharGrafico();
  desenharModelos(dias);
  desenharErros();
}

function escreverManchete(dias) {
  // depois do meio-dia a máxima de hoje já quase passou: o que interessa é amanhã
  const cedo = horaLocal(horaAgora()) < 12;
  const p = cedo && dias[0].d === hoje() ? dias[0] : dias.find((x) => x.d === hoje() + 1) || dias[0];
  $('pv-t').textContent = `${nomeDoDia(p.d)}, máxima de ${graus(p.max.v)} e mínima de ${graus(p.min.v)}`;
  const frases = [];
  const n = normalDe(p);
  if (n) {
    const desvio = p.max.v - n[0];
    const quanto = Math.abs(desvio) < 0.75 ? 'perto do' : `${graus(Math.abs(desvio))} ${desvio > 0 ? 'acima do' : 'abaixo do'}`;
    frases.push(`Máxima ${quanto} normal de ${MESES[partes(p.d).mes]}.`);
  }
  const f = margem('max', p);
  if (f) frases.push(`Em 8 de cada 10 casos, ela fica entre ${numero(f[0], 0)} e ${graus(f[1])}.`);
  const chance = chanceDeChuva(p);
  if (chance !== null) frases.push(`Chance de chuva: ${chance}%.`);
  else if (p.chuva)
    frases.push(
      p.chuva[0]
        ? `${p.chuva[0]} de ${p.chuva[1]} modelos ${plural(p.chuva[0], 'prevê', 'preveem')} chuva.`
        : 'Nenhum modelo prevê chuva.',
    );
  const { ate } = dias[0];
  frases.push(`Atualizada em ${momento(previsao.em)}${ate ? `, com o que a estação mediu até as ${ate}h` : ''}.`);
  $('pv-p').textContent = frases.join(' ');
}

/* ---------- alertas ---------- */
/** Os alertas que ainda valem, em palavras e com os números de quando o robô os calculou. nomeDe: como chamar cada dia. */
function avisosEmPalavras(nomeDe) {
  const dias = diasAFrente(false);
  const doDia = (k) => dias.find((p) => p.k === k);
  return (previsao.avisos || []).flatMap((a) => {
    const [de, ate] = [doDia(Math.max(a.de, dias[0].k)), doDia(a.ate)];
    if (!de || !ate || a.ate < dias[0].k) return [];
    const p = doDia(a.pico) || de;
    const aviso = escreverAviso(a, { dia: partes(p.d).dia, max: p.max.v, min: p.min.v }, normalDe(p));
    if (!aviso) return [];
    const ligacao = ate.d - de.d === 1 ? 'e' : 'a';
    // onda que já vinha de antes: o começo de verdade, para não parecer que ela nasceu hoje
    const comeco = a.jaFaz > 0 && !a.de ? dias[0].d - dias[0].k - a.jaFaz : null;
    const periodo = de === ate ? nomeDe(de.d) : `${nomeDe(de.d)} ${ligacao} ${nomeDe(ate.d).toLowerCase()}`;
    const quando = comeco === null ? periodo : `desde ${nomeDe(comeco)}, até ${nomeDe(ate.d).toLowerCase()}`;
    return { ...aviso, quando: `${aviso.nome} · ${quando}`, falta: Math.max(0, de.d - hoje()), dias: [de.d, ate.d] };
  });
}

function desenharAvisos(dias) {
  const todos = avisosEmPalavras(nomeDoDia);
  const item = (a) =>
    cria(
      'li',
      { className: `${a.cor}${a.falta ? ' futuro' : ''}` },
      cria('strong', {}, a.titulo),
      cria('span', { className: 'quando' }, a.quando),
      ...(a.falta ? [cria('p', { className: 'espera' }, `Ainda não está em vigor: começa ${daquiA(a.falta)}.`)] : []),
      cria('p', {}, a.texto),
      ...(a.acerto ? [cria('p', { className: 'suave' }, `${a.acerto} ${a.comum}`.trim())] : []),
    );
  const lista = (itens) => cria('ul', { className: 'avisos' }, ...itens.map(item));
  const hojeMesmo = todos.filter((a) => !a.falta);
  const futuros = todos.filter((a) => a.falta).sort((a, b) => a.falta - b.falta);
  $('pv-avisos').replaceChildren(
    ...(hojeMesmo.length ? [cria('h2', { className: 'grupo' }, 'Em vigor hoje'), lista(hojeMesmo)] : []),
    ...(futuros.length ? previstos(lista(futuros)) : []),
  );
  $('pv-calmo').hidden = Boolean(todos.length) || !previsao.avisos;
  $('pv-calmo').textContent = `Sem alertas até ${nomeDoDia(dias.at(-1).d).toLowerCase()}.`;
}
/** Título com a chave que mostra ou esconde os detalhes. Desligada, cada alerta fica numa linha: nome, nível e dias. */
function previstos(lista) {
  const chave = cria('input', { type: 'checkbox', id: 'pv-detalhes', checked: estadoDe('previstos') });
  chave.setAttribute('role', 'switch');
  const aplicar = () => lista.classList.toggle('curto', !chave.checked);
  chave.onchange = () => {
    guardarEstado('previstos', chave.checked);
    aplicar();
  };
  aplicar();
  const titulo = cria('h2', { className: 'grupo' }, 'Previstos, ainda não em vigor');
  return [cria('div', { className: 'grupo-chave' }, titulo, cria('label', { className: 'chave' }, chave, 'Detalhes')), lista];
}
const daquiA = (dias) => (dias === 1 ? 'amanhã' : `em ${dias} dias`);

$('pv-passados').onclick = async () => (await import('./passados.js')).abrir();
$('pv-notificar').onclick = async () => (await import('./notificacoes.js')).abrir();

/* ---------- os próximos dias ---------- */
const chanceDeChuva = ({ chuva }) => arredondarChance(chuva?.[3]);
function textoDaChuva(p) {
  if (!p.chuva) return '';
  const [quantos, total, mm] = p.chuva;
  const chance = chanceDeChuva(p);
  if (chance !== null) return `chuva ${chance}%${mm >= 1 ? `, ${numero(mm, 0)} mm` : ''}`;
  if (!quantos) return 'sem chuva';
  return `chuva em ${quantos} de ${total} modelos${mm >= 1 ? `, ${numero(mm, 0)} mm` : ''}`;
}

/** Pontas do eixo de temperatura, em múltiplos de 5. */
function escalaDos(dias) {
  const valores = dias.flatMap((p) => [
    p.min.v,
    p.max.v,
    ...(margem('min', p) || []),
    ...(margem('max', p) || []),
    ...(normalDe(p)?.slice(0, 2) || []),
  ]);
  const [min, max] = extremos(valores);
  const a = Math.floor((min - 0.5) / 5) * 5;
  const b = Math.ceil((max + 0.5) / 5) * 5;
  return { a, b };
}

/** Uma linha por dia, com o eixo na primeira. */
function linhasDosDias(dias) {
  const { a, b } = escalaDos(dias);
  const x = (v) => `${((v - a) / (b - a)) * 100}%`;
  const grade = [];
  for (let v = a; v <= b; v += 5) grade.push(v);

  const marca = (classe, de, ate) => {
    const i = cria('i', { className: classe });
    i.style.left = x(de);
    if (ate != null) i.style.right = `calc(100% - ${x(ate)})`;
    return i;
  };
  const eixo = cria(
    'div',
    { className: 'trilho' },
    ...grade.map((v) => {
      const s = cria('span', { className: v % 10 ? 'impar' : '' }, `${v}°`);
      s.style.left = x(v);
      return s;
    }),
  );
  const linhaDoEixo = cria(
    'li',
    { className: 'dia eixo', 'aria-hidden': 'true' },
    cria('span'),
    cria('span', { className: 'chuva' }),
    cria('span'),
    eixo,
    cria('span'),
  );

  const linhas = dias.map((p) => {
    const [fMin, fMax, n] = [margem('min', p), margem('max', p), normalDe(p)];
    const trilho = cria(
      'div',
      { className: 'trilho', 'aria-hidden': 'true' },
      ...grade.map((v) => marca('grade', v)),
      marca('fio', p.min.v, p.max.v),
      ...(fMin ? [marca('margem min', ...fMin)] : []),
      ...(fMax ? [marca('margem max', ...fMax)] : []),
      ...(n ? [marca('normal', n[1]), marca('normal', n[0])] : []),
      marca('bola min', p.min.v),
      marca('bola max', p.max.v),
    );
    const umaCasa = (v) => `${numero(v, 1)} °C`;
    const faixa = (f) => (f && f[1] - f[0] >= 0.1 ? [['faixa', `${numero(f[0], 1)} a ${umaCasa(f[1])}`]] : []);
    const medida = ({ medido }) => (existe(medido) ? [[`medida até as ${p.ate}h`, umaCasa(medido)]] : []);
    ligarDica(trilho, {
      n: 1,
      teclado: false,
      indiceEm: () => 0,
      xDe: () => 0,
      conteudo: () => ({
        titulo: nomeDoDia(p.d),
        linhas: [
          ['Máxima', umaCasa(p.max.v), 'var(--laranja)'],
          ...faixa(fMax),
          ...medida(p.max),
          ['Mínima', umaCasa(p.min.v), 'var(--azul)'],
          ...faixa(fMin),
          ...medida(p.min),
          ...(n ? [['Normal do mês', `${numero(n[1], 1)} e ${umaCasa(n[0])}`]] : []),
          ...(existe(p.chuva?.[1]) ? [['Preveem chuva', `${p.chuva[0]} de ${p.chuva[1]} modelos`]] : []),
        ],
      }),
    });
    const grau = (v, nome) =>
      cria('span', { className: 'grau' }, cria('span', { className: 'so-leitor' }, `${nome} `), `${numero(v, 0)}°`);
    return cria(
      'li',
      { className: 'dia' },
      cria('span', { className: 'quando' }, nomeDoDia(p.d)),
      cria('span', { className: 'chuva' }, textoDaChuva(p)),
      grau(p.min.v, 'mínima'),
      trilho,
      grau(p.max.v, 'máxima'),
    );
  });
  return [linhaDoEixo, ...linhas];
}

/* ---------- previsão estendida ---------- */
const diasLonge = (dias) =>
  (previsao.longe || [])
    .map((p) => ({ ...p, d: deIso(p.dia), chuva: [0, null, null, p.chuva] }))
    .filter((p) => p.d > dias.at(-1).d);

/** Os dias depois do último da previsão principal, até o 15º. Ficam fora dos alertas, da imagem e do arquivo para aplicativos. */
function desenharLonge(dias) {
  const longe = diasLonge(dias);
  $('mo-longe').hidden = !longe.length;
  if (!longe.length) return;
  $('lo-t').textContent = `Previsão estendida, até ${diaCurto(longe.at(-1).d).split(' ')[1]}`;
  $('lo-p').textContent = 'Uma tendência para os dias seguintes. Quanto mais longe, mais ela se aproxima do normal do mês.';
  $('lo-dias').replaceChildren(...linhasDosDias(longe));
  const soma = previsao.longeChuva;
  $('lo-mm').hidden = !soma;
  if (soma)
    $('lo-mm').textContent =
      `Chuva somada nestes ${soma.dias} dias: perto de ${numero(soma.mm, 0)} mm, contra ${numero(soma.normal, 0)} do normal. ` +
      'Não há mm por dia porque, a esta distância, eles erraram mais nos testes do que dizer zero todos os dias.';
  $('lo-aviso').replaceChildren(
    cria('strong', {}, 'Esta parte não é confiável.'),
    ' Em testes com previsões de maio a dezembro de 2026, a máxima errou em média 2,3 °C com 8 dias de antecedência e 3,1 °C com 14. ' +
      'Repetir o normal do mês erraria 3,2 °C. Use só para ver se a tendência é de mais calor, frio ou chuva, nunca para escolher um dia. ' +
      'Estes dias não geram alertas.',
  );
}

/* ---------- gráfico ---------- */
let quantosDias = 8;
/** Dias, alertas e soma da chuva no formato do gráfico; com 15 dias, os da estendida entram marcados. */
function dadosDoGrafico(nomeDe = nomeDoDia) {
  const dias = diasAFrente();
  const todos = quantosDias > 8 ? [...dias, ...diasLonge(dias).map((p) => ({ ...p, longe: true }))] : dias;
  const lugar = (d) => todos.findIndex((p) => p.d === d);
  const avisos = avisosEmPalavras(nomeDe)
    .map((a) => ({ titulo: a.titulo, quando: a.quando, cor: a.cor, falta: a.falta, de: lugar(a.dias[0]), ate: lugar(a.dias[1]) }))
    .sort((a, b) => a.falta - b.falta);
  const doGrafico = todos.map((p) => ({
    ...p,
    semana: partes(p.d).semana,
    dia: partes(p.d).dia,
    max: p.max.v,
    min: p.min.v,
    faixaMax: margem('max', p),
    faixaMin: margem('min', p),
    normal: normalDe(p)?.slice(0, 2),
    chance: chanceDeChuva(p),
    mm: p.chuva?.[2],
  }));
  return { dias: doGrafico, avisos, soma: previsao.longeChuva };
}

async function desenharGrafico() {
  $('gr-ate').hidden = !diasLonge(diasAFrente()).length;
  if (!$('mo-grafico').open) return;
  const { desenharNaPagina } = await import('./grafico.js');
  const dados = dadosDoGrafico();
  const { dias } = dados;
  const umaCasa = (v) => `${numero(v, 1)} °C`;
  const faixa = (f) => (f ? [['faixa', `${numero(f[0], 1)} a ${umaCasa(f[1])}`]] : []);
  desenharNaPagina($('gr'), dados, {
    descricao: `Máxima, mínima e chance de chuva de ${diaCurto(dias[0].d)} a ${diaCurto(dias.at(-1).d)}.`,
    conteudo: (i) => {
      const p = dias[i];
      return {
        titulo: nomeDoDia(p.d),
        linhas: [
          ['Máxima', umaCasa(p.max), 'var(--laranja)'],
          ...faixa(p.faixaMax),
          ['Mínima', umaCasa(p.min), 'var(--azul)'],
          ...faixa(p.faixaMin),
          ...(existe(p.chance) ? [['Chance de chuva', `${p.chance}%`]] : []),
          ...(p.mm >= 1 ? [['Chuva', `${numero(p.mm, 0)} mm`]] : []),
        ],
      };
    },
  });
  $('gr-n').textContent =
    'Laranja, máxima; azul, mínima. A cor clara em volta acertou 8 de cada 10 dias, e o tracejado é o normal do mês.' +
    (quantosDias > 8 ? ' No fundo cinza, a previsão estendida, que não é confiável.' : '');
}
/** Muda a largura, abre o módulo: só o gráfico depende disso. */
export const redesenhar = () => previsao && !$('pv-corpo').hidden && desenharGrafico();
$('gr-ate').onchange = ({ target }) => {
  quantosDias = +target.value;
  desenharGrafico();
};
$('gr-png').onclick = async () => {
  const botao = $('gr-png');
  botao.disabled = true;
  try {
    const { desenharPng } = await import('./grafico.js');
    const dados = dadosDoGrafico((d) => diaCurto(d).split('/')[0]); // pode ser vista outro dia: nada de "hoje"
    const { dias } = dados;
    const imagem = await desenharPng(dados, {
      titulo: 'Previsão para José Bonifácio',
      subtitulo: `${diaCurto(dias[0].d)} a ${diaCurto(dias.at(-1).d)}, atualizada em ${momento(previsao.em)}`,
      rodape: [
        'A cor clara em volta das linhas acertou 8 de cada 10 dias.',
        ...(dados.avisos.length ? ['Alertas automáticos do site, não oficiais. Cheio, em vigor; vazado, previsto.'] : []),
        ...(dias.some((p) => p.longe) ? ['No fundo cinza, a previsão estendida, que não é confiável.'] : []),
        `${location.host}${location.pathname}, com dados de INMET e Open-Meteo`,
      ],
    });
    baixar(`grafico-jose-bonifacio-${iso(hoje())}.png`, imagem);
    responder(botao, 'Gráfico baixado');
  } catch {
    responder(botao, 'Não deu para criar a imagem');
  } finally {
    botao.disabled = false;
  }
};

/* ---------- modelos ---------- */
const VALOR = 0; // posições em cada linha de modelo, como o robô escreve
const PESO = 1;
const ERRO_CRU = 2;
const ERRO_CORRIGIDO = 3;
const EMPRESTADO = 4; // erro do próprio dia, por falta de histórico

function desenharModelos(dias) {
  const v = document.querySelector('#pv-qual input:checked').value;
  const amanha = dias.find((p) => p.k === 1) || dias[0];
  const rodadas = previsao.rodadas || {};
  const dados = (id, p = amanha) => p[v].m[id];
  const ids = [...new Set([...dias.flatMap((p) => Object.keys(p[v].m)), ...Object.keys(rodadas)])].sort(
    (x, y) => (dados(y)?.[PESO] || 0) - (dados(x)?.[PESO] || 0),
  );

  const novos = ids.filter((id) => dados(id)?.[EMPRESTADO]).map(nomeDoModelo);
  $('pv-mp').textContent =
    'Em °C, já sem o viés. Peso e erro são de previsões feitas 1 dia antes, e os dias recentes contam mais.' +
    (novos.length ? ` (*) ${novos.join(' e ')}: erro do próprio dia, por falta de histórico.` : '');

  const velhas = ids.filter((id) => existe(rodadas[id]) && previsao.em / 36e5 - rodadas[id] > previsao.velha);
  // a rodada fica em UTC, como os centros a chamam: 12Z são 9h de Brasília
  const rodada = (id) => {
    if (!existe(rodadas[id])) return '–';
    const t = new Date(rodadas[id] * 36e5).toISOString();
    return `${+t.slice(8, 10)}/${+t.slice(5, 7)} ${t.slice(11, 13)}Z${velhas.includes(id) ? ' (velha)' : ''}`;
  };
  $('pv-rod').textContent = Object.values(rodadas).some(existe)
    ? 'Rodada é a hora em que o modelo começou o cálculo: 12Z são 9h em Brasília.' +
      (velhas.length
        ? ` ${velhas.map(nomeDoModelo).join(' e ')} ${plural(velhas.length, 'está', 'estão')} fora da combinada, com mais de ${previsao.velha} horas.`
        : '')
    : '';

  const erro = (id, qual) => (dados(id) ? numero(dados(id)[qual], 1) + (dados(id)[EMPRESTADO] ? '*' : '') : '–');
  const ajustes = dias.map((p) => p[v].ajuste);
  const correcoes = dias.map((p) => p[v].correcao);
  preencherTabela(
    $('pv-mod'),
    [
      'Modelo',
      ...dias.map((p) => nomeDoDia(p.d)),
      'Peso',
      { texto: 'Erro corrigido', classe: 'quebra' },
      { texto: 'Erro sem correção', classe: 'quebra' },
      'Rodada',
    ],
    [
      {
        celulas: [
          'Combinada',
          ...dias.map((p) => ({ texto: numero(p[v].v, 1), classe: 'forte' })),
          '',
          { texto: numero(previsao.erro[v][1]?.recente, 1), classe: 'forte' },
          '',
          '',
        ],
      },
      ...(ajustes.some(existe)
        ? [{ classe: 'referencia', celulas: ['Ajuste pelo tempo', ...ajustes.map((x) => comSinal(x, 1)), '', '', '', ''] }]
        : []),
      ...(correcoes.some(existe)
        ? [
            {
              classe: 'referencia',
              celulas: ['Medições de hoje', ...correcoes.map((x) => (existe(x) ? comSinal(x, 1) : '')), '', '', '', ''],
            },
          ]
        : []),
      ...ids.map((id) => ({
        celulas: [
          nomeDoModelo(id),
          ...dias.map((p) => numero(dados(id, p)?.[VALOR], 1)),
          dados(id)?.[PESO] ? `${dados(id)[PESO]}%` : '–',
          erro(id, ERRO_CORRIGIDO),
          erro(id, ERRO_CRU),
          rodada(id),
        ],
      })),
    ],
  );
}

/* ---------- histórico de acerto ---------- */
function desenharErros() {
  const { max, min } = previsao.erro;
  const e1 = max[1];
  $('pv-ep').textContent = e1
    ? `Erro médio no último ano, em ${e1.n} dias medidos.` +
      (previsao.desde ? ` Antes de ${diaCurto(deIso(previsao.desde)).split(' ')[1]}, é uma simulação com a receita atual.` : '')
    : '';
  const lado = (e) => [
    { texto: numero(e?.mae, 1), classe: 'forte' },
    e?.cru ? `${numero(e.cru[1], 1)} (${nomeDoModelo(e.cru[0])})` : '–',
    e ? `${e.ate2}%` : '–',
  ];
  preencherTabela(
    $('pv-err'),
    [
      'Antecedência',
      'Máxima (°C)',
      'Melhor modelo sozinho',
      'Acerto ±2 °C',
      'Mínima (°C)',
      'Melhor modelo sozinho',
      'Acerto ±2 °C',
    ],
    ANTECEDENCIAS.map((k) => ({
      celulas: [k ? `${k} ${plural(k, 'dia', 'dias')}` : 'próprio dia', ...lado(max[k]), ...lado(min[k])],
    })),
  );
}

/* ---------- imagem ---------- */
$('pv-png').onclick = async () => {
  const botao = $('pv-png');
  const dias = diasAFrente();
  botao.disabled = true;
  try {
    const { desenharImagem } = await import('./imagem.js');
    const nome = (d) => diaCurto(d).split('/')[0]; // a imagem pode ser vista outro dia: nada de "hoje"
    const avisos = avisosEmPalavras(nome).map((a) => ({
      ...a,
      espera: a.falta ? `Em ${diaCurto(hoje()).split(' ')[1]}, data desta imagem, ainda não estava em vigor.` : '',
    }));
    const imagem = await desenharImagem({
      titulo: 'Previsão para José Bonifácio',
      subtitulo: `${diaCurto(dias[0].d)} a ${diaCurto(dias.at(-1).d)}, atualizada em ${momento(previsao.em)}`,
      avisos,
      dias: dias.map((p) => ({
        nome: nome(p.d),
        chuva: textoDaChuva(p),
        min: p.min.v,
        max: p.max.v,
        margemMin: margem('min', p),
        margemMax: margem('max', p),
        normal: normalDe(p)?.slice(0, 2),
      })),
      escala: escalaDos(dias),
      rodape: [
        'Azul, mínima; laranja, máxima. A faixa em volta acertou 8 de cada 10 dias; o traço é o normal do mês.',
        ...(avisos.length
          ? ['Alertas automáticos do site, não oficiais. Para tempo severo, consulte o INMET e a Defesa Civil.']
          : []),
        `${location.host}${location.pathname}, com dados de INMET e Open-Meteo`,
      ],
    });
    baixar(`previsao-jose-bonifacio-${iso(hoje())}.png`, imagem);
    responder(botao, 'Imagem baixada');
  } catch {
    responder(botao, 'Não deu para criar a imagem');
  } finally {
    botao.disabled = false;
  }
};

$('pv-qual').onchange = () => desenharModelos(diasAFrente());
