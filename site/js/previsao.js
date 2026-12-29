// Aba Previsão: a máxima e a mínima dos próximos dias, combinando os modelos.
import { ANTECEDENCIAS, nomeDoModelo } from './config.js';
import { carregarClimatologia, carregarPrevisao, oIndice } from './dados.js';
import { ligarDica } from './dica.js';
import { comSinal, existe, extremos, numero, plural } from './numeros.js';
import { $, baixar, cria, preencherTabela, responder } from './pagina.js';
import { MESES, deIso, diaCurto, hoje, horaAgora, horaLocal, iso, momento, partes } from './tempo.js';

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
}

/** Os dias que ainda interessam: a última coleta pode ser de ontem. k é a antecedência em relação a ela. */
function diasAFrente() {
  const agora = hoje();
  return previsao.prox.map((p, k) => ({ ...p, k, d: deIso(p.dia) })).filter((p) => p.d >= agora && p.max && p.min);
}

/** Faixa em que caem 8 de cada 10 dias. A de hoje usa a de 1 dia antes: a do próprio dia só vale para as últimas horas. */
function margem(v, p) {
  const e = previsao.erro[v][Math.max(1, p.k)];
  return e ? [p[v].v + e.lo, p[v].v + e.hi] : null;
}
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
  desenharDias(dias);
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
    frases.push(`A máxima fica ${quanto} normal de ${MESES[partes(p.d).mes]}.`);
  }
  const f = margem('max', p);
  if (f) frases.push(`Pelos erros do último ano, a chance é de 80% de ela ficar entre ${numero(f[0], 0)} e ${graus(f[1])}.`);
  const chance = chanceDeChuva(p);
  if (chance !== null) frases.push(`A chance de chuva é de ${chance}%.`);
  else if (p.chuva)
    frases.push(
      p.chuva[0]
        ? `${p.chuva[0]} de ${p.chuva[1]} modelos ${plural(p.chuva[0], 'prevê', 'preveem')} chuva.`
        : 'Nenhum modelo prevê chuva.',
    );
  frases.push(`Atualizada em ${momento(previsao.em)}.`);
  $('pv-p').textContent = frases.join(' ');
}

/* ---------- avisos ---------- */
const COR_DO_AVISO = { calor: 'laranja', subida: 'laranja', seco: 'laranja' }; // os outros, azul

/** Título e explicação de cada aviso. p é o dia mais forte dele. */
const TEXTO_DO_AVISO = {
  calor: (a, p) => [
    a.seguidos >= 5 ? 'Onda de calor' : 'Calor fora do normal',
    `Máxima de até ${graus(p.max.v)}, com normal de ${graus(normalDe(p)?.[0])}. ` +
      (a.total ? `${a.quantos} de ${a.total} modelos preveem 5\u00a0°C ou mais acima do normal. ` : '') +
      (a.seguidos > a.ate - a.de + 1 ? `Contando os dias já medidos, seriam ${a.seguidos} seguidos assim.` : ''),
  ],
  frio: (a, p) => [
    'Frio fora do normal',
    `Mínima de ${graus(p.min.v)} e máxima de ${graus(p.max.v)}, com normal de ${graus(normalDe(p)?.[1])} e ${graus(normalDe(p)?.[0])}.`,
  ],
  geada: (a, p) => [
    'Risco de geada',
    `Mínima de ${graus(p.min.v)} na estação. Rente ao chão costuma fazer uns 4\u00a0°C a menos, o que já pode gelar a relva.`,
  ],
  queda: (a, p) => ['Queda de temperatura', `A máxima cai ${graus(-a.valor)} em dois dias e chega a ${graus(p.max.v)}.`],
  subida: (a, p) => ['Esquenta rápido', `A máxima sobe ${graus(a.valor)} em dois dias e chega a ${graus(p.max.v)}.`],
  chuva: (a) => [
    'Chuva forte',
    `${a.quantos} de ${a.total} modelos preveem ${a.limite}\u00a0mm ou mais no mesmo dia. O mais chuvoso prevê ${numero(a.valor, 0)}\u00a0mm.`,
  ],
  temporal: (a) => [
    'Temporal possível',
    `A maioria dos modelos prevê chuva, com rajadas em torno de ${numero(a.valor, 0)}\u00a0km/h.`,
  ],
  seco: (a) => ['Ar seco', `A umidade cai a cerca de ${numero(a.valor, 0)}% à tarde.`],
};

/** Os avisos que ainda valem, em palavras. nomeDe: como chamar cada dia. */
function avisosDos(dias, nomeDe) {
  const doDia = (k) => dias.find((p) => p.k === k);
  return (previsao.avisos || []).flatMap((a) => {
    const [de, ate] = [doDia(Math.max(a.de, dias[0].k)), doDia(a.ate)];
    if (!TEXTO_DO_AVISO[a.tipo] || !de || !ate || a.ate < dias[0].k) return [];
    const [titulo, texto] = TEXTO_DO_AVISO[a.tipo](a, doDia(a.pico) || de);
    return {
      titulo,
      quando: de === ate ? nomeDe(de.d) : `${nomeDe(de.d)} a ${nomeDe(ate.d).toLowerCase()}`,
      texto: texto.trim(),
      acerto: existe(a.acerto)
        ? `Avisos assim se confirmaram em cerca de ${a.acerto}% das vezes.`
        : 'Ainda há poucos casos para medir o acerto.',
      comum: existe(a.comum) ? `É algo que acontece em ${Math.max(1, a.comum)}% dos dias.` : '',
      cor: COR_DO_AVISO[a.tipo] || 'azul',
    };
  });
}

function desenharAvisos(dias) {
  const itens = avisosDos(dias, nomeDoDia).map((a) =>
    cria(
      'li',
      { className: a.cor },
      cria('strong', {}, a.titulo),
      cria('span', { className: 'quando' }, a.quando),
      cria('p', {}, a.texto),
      ...(a.acerto ? [cria('p', { className: 'suave' }, `${a.acerto} ${a.comum}`.trim())] : []),
    ),
  );
  $('pv-avisos').replaceChildren(...itens);
  $('pv-avisos').hidden = !itens.length;
  $('pv-calmo').hidden = Boolean(itens.length) || !previsao.avisos;
  $('pv-calmo').textContent =
    `Sem avisos até ${nomeDoDia(dias.at(-1).d)}: os modelos não indicam calor, frio, geada, chuva forte, temporal, ar seco nem mudança brusca fora do comum.`;
}

/* ---------- os próximos dias ---------- */
/** Em passos de 5%: a conta não é mais precisa que isso. Nunca promete 0 nem 100. */
function chanceDeChuva({ chuva }) {
  if (!existe(chuva?.[3])) return null;
  return Math.min(95, Math.max(5, Math.round(chuva[3] / 5) * 5));
}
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

function desenharDias(dias) {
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
    const faixa = (f) => (f ? [['faixa', `${numero(f[0], 1)} a ${umaCasa(f[1])}`]] : []);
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
          ['Mínima', umaCasa(p.min.v), 'var(--azul)'],
          ...faixa(fMin),
          ...(n ? [['Normal do mês', `${numero(n[1], 1)} e ${umaCasa(n[0])}`]] : []),
          ...(p.chuva ? [['Preveem chuva', `${p.chuva[0]} de ${p.chuva[1]} modelos`]] : []),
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
  $('pv-dias').replaceChildren(linhaDoEixo, ...linhas);
}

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
  const um = novos.length === 1;
  $('pv-mp').textContent =
    'Valores em °C, já sem o viés de cada um. O peso segue o erro que sobra depois disso, medido nos últimos 90 dias com previsões feitas 1 dia antes: um modelo que erra sempre para o mesmo lado é fácil de corrigir.' +
    (novos.length
      ? ` (*) ${novos.join(' e ')} ainda não ${um ? 'tem' : 'têm'} histórico de 1 dia antes: ${um ? 'o erro mostrado é' : 'os erros mostrados são'} do próprio dia, e o peso fica limitado ao do melhor modelo.`
      : '');

  const velhas = ids.filter((id) => existe(rodadas[id]) && previsao.em / 36e5 - rodadas[id] > previsao.velha);
  // a rodada fica em UTC, como os centros a chamam: 12Z são 9h de Brasília
  const rodada = (id) => {
    if (!existe(rodadas[id])) return '–';
    const t = new Date(rodadas[id] * 36e5).toISOString();
    return `${+t.slice(8, 10)}/${+t.slice(5, 7)} ${t.slice(11, 13)}Z${velhas.includes(id) ? ' (velha)' : ''}`;
  };
  $('pv-rod').textContent = Object.values(rodadas).some(existe)
    ? 'Rodada é a hora em que o modelo começou o cálculo usado aqui, no horário universal: 12Z são 9h em Brasília.' +
      (velhas.length
        ? ` ${velhas.map(nomeDoModelo).join(' e ')} ${plural(velhas.length, 'está', 'estão')} fora da combinada, com rodada de mais de ${previsao.velha} horas.`
        : '')
    : '';

  const erro = (id, qual) => (dados(id) ? numero(dados(id)[qual], 1) + (dados(id)[EMPRESTADO] ? '*' : '') : '–');
  const ajustes = dias.map((p) => p[v].ajuste);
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
          { texto: numero(previsao.erro[v][1]?.m90, 1), classe: 'forte' },
          '',
          '',
        ],
      },
      ...(ajustes.some(existe)
        ? [{ classe: 'referencia', celulas: ['Ajuste pelo tempo', ...ajustes.map((x) => comSinal(x, 1)), '', '', '', ''] }]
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
    ? `Erro médio no último ano, contra ${e1.n} dias medidos na A735.` +
      (previsao.desde
        ? ` Até a véspera de ${diaCurto(deIso(previsao.desde)).split(' ')[1]}, é uma simulação da receita atual, em que cada data só usa previsões e medições anteriores a ela. Dali em diante, conta o que foi publicado aqui.`
        : '')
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
    const avisos = avisosDos(dias, nome);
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
          ? ['Avisos automáticos do site, não oficiais. Para tempo severo, consulte o INMET e a Defesa Civil.']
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
