// A previsão dos próximos dias numa imagem PNG, para guardar ou mandar para alguém. Só é carregado quando alguém pede.
import { numero } from './numeros.js';

const LARGURA = 1080;
const BORDA = 64;
const TOPO = 268;
const ALTO = 112; // de cada dia
const PE = 132;
const TRILHO = [404, 916];

/** As cores da página no tema pedido, "light" ou "dark". */
function coresDaPagina(tema) {
  const amostra = document.createElement('span');
  amostra.style.colorScheme = tema;
  document.body.append(amostra);
  const cor = (nome) => {
    amostra.style.color = `var(--${nome})`;
    return getComputedStyle(amostra).color;
  };
  const nomes = ['fundo', 'tinta', 'suave', 'linha', 'azul', 'laranja'];
  const cores = Object.fromEntries(nomes.map((n) => [n, cor(n)]));
  amostra.remove();
  return cores;
}

const TITULO = 'Condensada, "Arial Narrow", sans-serif';
const TEXTO = 'Barlow, Arial, sans-serif';

/**
 * @param dias { nome, data, chuva, min, max, margemMin, margemMax, normal: [máx, mín] } de cada linha
 * @param escala { a, b }: temperaturas das pontas do eixo
 * @param rodape linhas de texto do pé
 * @param tema "light" ou "dark"
 * @returns {Promise<Blob>}
 */
export async function desenharImagem({ titulo, subtitulo, dias, escala: { a, b }, rodape, tema }) {
  await Promise.all([`600 40px Condensada`, `500 40px Condensada`, `400 24px Barlow`].map((f) => document.fonts.load(f)));
  const altura = TOPO + dias.length * ALTO + PE;
  const tela = document.createElement('canvas');
  tela.width = LARGURA;
  tela.height = altura;
  const g = tela.getContext('2d');
  const cor = coresDaPagina(tema);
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
  rodape.forEach((texto, i) => escrever(texto, BORDA, fim + 46 + i * 34, `400 22px ${TEXTO}`, cor.suave));

  return new Promise((certo, errado) => tela.toBlob((blob) => (blob ? certo(blob) : errado(Error('sem imagem'))), 'image/png'));
}
