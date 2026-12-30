// A previsão dos próximos dias numa imagem PNG, para guardar ou mandar para alguém. Só é carregado quando alguém pede.
import { NIVEIS } from './avisos.js';
import { numero } from './numeros.js';

const LARGURA = 1080;
const BORDA = 64;
const CABECALHO = 188; // título e data
const EIXO = 80; // espaço até a primeira linha, com os graus
const ALTO = 112; // de cada dia
const PE = 64;
const LINHA_DO_PE = 34;
const AVISO = { margem: 28, titulo: 38, linha: 32, espaco: 14 };
const TRILHO = [404, 916];

/** As cores da página, já no tema claro ou escuro de agora. */
export function coresDaPagina() {
  const amostra = document.createElement('span');
  document.body.append(amostra);
  const cor = (nome) => {
    amostra.style.color = `var(--${nome})`;
    return getComputedStyle(amostra).color;
  };
  const nomes = ['fundo', 'painel', 'tinta', 'suave', 'linha', 'azul', 'laranja', ...NIVEIS.map((n) => `aviso-${n}`)];
  const cores = Object.fromEntries(nomes.map((n) => [n, cor(n)]));
  amostra.remove();
  return cores;
}

const TITULO = 'Condensada, "Arial Narrow", sans-serif';
const TEXTO = 'Barlow, Arial, sans-serif';

/** Quebra o texto em linhas que cabem na largura. */
function emLinhas(g, texto, largura) {
  const linhas = [];
  for (const palavra of texto.split(' ')) {
    const junto = linhas.length ? `${linhas.at(-1)} ${palavra}` : palavra;
    if (linhas.length && g.measureText(junto).width <= largura) linhas[linhas.length - 1] = junto;
    else linhas.push(palavra);
  }
  return linhas;
}

/**
 * @param avisos { titulo, quando, texto, acerto, cor, espera, falta } de cada alerta, acima dos dias
 * @param dias { nome, data, chuva, min, max, margemMin, margemMax, normal: [máx, mín] } de cada linha
 * @param escala { a, b }: temperaturas das pontas do eixo
 * @param rodape linhas de texto do pé
 * @returns {Promise<Blob>}
 */
export async function desenharImagem({ titulo, subtitulo, avisos, dias, escala: { a, b }, rodape }) {
  await Promise.all([`600 40px Condensada`, `500 40px Condensada`, `400 24px Barlow`].map((f) => document.fonts.load(f)));
  const tela = document.createElement('canvas');
  const g = tela.getContext('2d');
  // o texto dos avisos decide a altura da imagem, e mudar a altura apaga a tela: mede antes de desenhar
  g.font = `400 24px ${TEXTO}`;
  const quadros = avisos.map((aviso) => {
    const largura = LARGURA - 2 * BORDA - 2 * AVISO.margem - 34;
    const linhas = [
      ...(aviso.espera ? [{ texto: aviso.espera, tinta: 'tinta' }] : []),
      ...emLinhas(g, aviso.texto, largura).map((texto) => ({ texto, tinta: 'tinta' })),
      ...(aviso.acerto ? emLinhas(g, aviso.acerto, largura) : []).map((texto) => ({ texto, tinta: 'suave' })),
    ];
    return { ...aviso, linhas, alto: 2 * AVISO.margem + AVISO.titulo + linhas.length * AVISO.linha };
  });
  const TOPO = CABECALHO + quadros.reduce((soma, q) => soma + q.alto + AVISO.espaco, 0) + EIXO;
  const altura = TOPO + dias.length * ALTO + PE + (rodape.length - 1) * LINHA_DO_PE + 4;
  tela.width = LARGURA;
  tela.height = altura;
  const cor = coresDaPagina();
  const x = (v) => TRILHO[0] + ((v - a) / (b - a)) * (TRILHO[1] - TRILHO[0]);
  const escrever = (texto, px, py, fonte, tinta, alinhar = 'left') => {
    g.font = fonte;
    g.fillStyle = tinta;
    g.textAlign = alinhar;
    g.fillText(texto, px, py);
  };
  const barra = (de, ate, y, alto, tinta, opacidade = 1) => {
    g.globalAlpha = opacidade;
    g.fillStyle = tinta;
    g.beginPath();
    g.roundRect(x(de), y - alto / 2, x(ate) - x(de), alto, alto / 2);
    g.fill();
    g.globalAlpha = 1;
  };
  const bola = (v, y, tinta) => {
    g.fillStyle = tinta;
    g.strokeStyle = cor.fundo;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(x(v), y, 13, 0, 2 * Math.PI);
    g.stroke();
    g.fill();
  };
  const normal = (v, y) => {
    g.globalAlpha = 0.55;
    g.fillStyle = cor.tinta;
    g.fillRect(x(v) - 2, y - 20, 4, 40);
    g.globalAlpha = 1;
  };

  g.fillStyle = cor.fundo;
  g.fillRect(0, 0, LARGURA, altura);
  escrever(titulo, BORDA, 114, `600 64px ${TITULO}`, cor.tinta);
  escrever(subtitulo, BORDA, 162, `400 28px ${TEXTO}`, cor.suave);

  let y0 = CABECALHO;
  for (const q of quadros) {
    g.fillStyle = cor.painel;
    g.beginPath();
    g.roundRect(BORDA, y0, LARGURA - 2 * BORDA, q.alto, 20);
    g.fill();
    const [px, py] = [BORDA + AVISO.margem, y0 + AVISO.margem + 26];
    g.fillStyle = g.strokeStyle = cor[`aviso-${q.cor}`];
    g.lineWidth = 4;
    g.beginPath();
    g.arc(px + 10, py - 11, q.falta ? 8 : 10, 0, 2 * Math.PI);
    if (q.falta)
      g.stroke(); // vazada: ainda não está em vigor
    else g.fill();
    escrever(q.titulo, px + 34, py, `600 34px ${TITULO}`, cor.tinta);
    const depois = px + 34 + g.measureText(q.titulo).width + 16;
    escrever(q.quando, depois, py, `500 28px ${TITULO}`, cor.suave);
    q.linhas.forEach(({ texto, tinta }, i) =>
      escrever(texto, px + 34, py + AVISO.titulo + i * AVISO.linha, `400 24px ${TEXTO}`, cor[tinta]),
    );
    y0 += q.alto + AVISO.espaco;
  }

  const fim = TOPO + dias.length * ALTO;
  g.fillStyle = cor.linha;
  for (let v = a; v <= b; v += 5) {
    g.fillStyle = cor.linha;
    g.fillRect(x(v) - 1, TOPO, 2, fim - TOPO);
    if (v % 10 === 0) escrever(`${v}°`, x(v), TOPO - 16, `500 24px ${TITULO}`, cor.suave, 'center');
  }
  dias.forEach((p, i) => {
    const y = TOPO + i * ALTO + ALTO / 2;
    g.fillStyle = cor.linha;
    g.fillRect(BORDA, TOPO + i * ALTO, LARGURA - 2 * BORDA, 2);
    escrever(p.nome, BORDA, y - 4, `600 36px ${TITULO}`, cor.tinta);
    escrever(p.chuva, BORDA, y + 30, `400 24px ${TEXTO}`, cor.suave);
    escrever(`${numero(p.min, 0)}°`, TRILHO[0] - 22, y + 15, `600 44px ${TITULO}`, cor.tinta, 'right');
    escrever(`${numero(p.max, 0)}°`, LARGURA - BORDA, y + 15, `600 44px ${TITULO}`, cor.tinta, 'right');
    barra(p.min, p.max, y, 8, cor.linha);
    if (p.margemMin) barra(...p.margemMin, y, 12, cor.azul, 0.32);
    if (p.margemMax) barra(...p.margemMax, y, 12, cor.laranja, 0.32);
    if (p.normal) for (const v of p.normal) normal(v, y);
    bola(p.min, y, cor.azul);
    bola(p.max, y, cor.laranja);
  });
  g.fillStyle = cor.linha;
  g.fillRect(BORDA, fim, LARGURA - 2 * BORDA, 2);
  rodape.forEach((texto, i) => escrever(texto, BORDA, fim + 46 + i * LINHA_DO_PE, `400 22px ${TEXTO}`, cor.suave));

  return new Promise((certo, errado) => tela.toBlob((blob) => (blob ? certo(blob) : errado(Error('sem imagem'))), 'image/png'));
}
