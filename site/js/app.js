// Arranque: liga as abas, os avisos, a atualização automática e o uso sem internet.
import { recarregar, limparCaixa, lerMinhas, lerRecentes, oIndice, sincronizar, usarEmbutido, esquecerAoVivo } from './dados.js';
import { aoMudarTema, iniciarTema } from './cores.js';
import { esconderDica } from './dica.js';
import { aplicarEndereco, iniciarEstado, lerEndereco } from './estado.js';
import './instalar.js';
import { iniciarModulos } from './modulos.js';
import { $, rolagemAcessivel } from './pagina.js';
import { hoje, momento } from './tempo.js';
import { atualizar, buscarAgora, esquecerBusca, iniciarValidacao, periodoAtual, redesenhar } from './validacao.js';

/** O robô é chamado de hora em hora, mas o GitHub atrasa ou pula várias vezes. */
const ATRASADO = 9 * 36e5; // o site busca sozinho as previsões recentes
const PARADO = 12 * 36e5; // aparece o aviso
const CONFERIR_A_CADA = 10 * 6e4;
/** Ao voltar para a página, confere mais cedo: quem volta quer ver o que há de novo. */
const AO_VOLTAR = 6e4;

/* ---------- abas ---------- */
const abas = {
  validacao: { titulo: 'Validação', abrir: abrirValidacao, redesenhar },
  previsao: {
    titulo: 'Previsão',
    abrir: async () => (await import('./previsao.js')).abrir(),
    redesenhar: async () => (await import('./previsao.js')).redesenhar(),
  },
  climatologia: {
    titulo: 'Climatologia',
    abrir: async () => (await import('./climatologia.js')).abrir(),
    redesenhar: async () => (await import('./climatologia.js')).desenhar(),
  },
};
let aberta = null;

function rotear() {
  const [nome, busca] = lerEndereco();
  const destino = nome in abas ? nome : aberta || 'validacao';
  if (destino === 'validacao' && [...busca].length) aplicarEndereco(busca);
  mostrarAba(destino);
}

async function mostrarAba(nome) {
  const mudou = aberta && aberta !== nome;
  aberta = nome;
  esconderDica();
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  document.title = `${abas[nome].titulo} · A735`;
  for (const outra in abas) $(`v-${outra}`).hidden = outra !== nome;
  document.querySelectorAll('.topo nav a').forEach((a) => {
    if (a.hash === `#${nome}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (mudou) scrollTo(0, 0);
  await abrirComRecado(nome);
}

async function abrirComRecado(nome) {
  const recado = { previsao: 'pv-p', climatologia: 'cl-p' }[nome];
  try {
    await abas[nome].abrir();
  } catch (e) {
    // o código desta página já saiu do servidor: só acontece logo depois de uma versão nova
    if (navigator.onLine && /module|import/i.test(e.message)) return recarregar();
    console.error(e);
    if (recado)
      $(recado).textContent = navigator.onLine
        ? `Não consegui carregar os dados. ${e.message}`
        : 'Você está sem internet, e esta aba ainda não foi aberta neste aparelho.';
  }
}

async function abrirValidacao() {
  await atualizar();
  if (Date.now() - oIndice().geradoEm > ATRASADO && navigator.onLine) await buscarAgora(false);
}

/* ---------- aviso de robô parado ---------- */
function avisarRobo() {
  const { coletadoEm, geradoEm, repo } = oIndice();
  const em = coletadoEm || geradoEm;
  const parado = Date.now() - em;
  $('alerta').hidden = parado < PARADO;
  if (parado < PARADO) return;
  const horas = Math.floor(parado / 36e5);
  $('alerta-t').textContent =
    `O robô não coleta previsões há ${horas < 48 ? `${horas} horas` : `${Math.floor(horas / 24)} dias`}.`;
  $('alerta-p').textContent = `A última coleta foi em ${momento(em)}, então a aba Previsão pode estar desatualizada.`;
  $('alerta-a').hidden = !repo;
  $('alerta-a').href = `https://github.com/${repo}/actions`;
}

/* ---------- atualização automática ---------- */
let conferidoEm = Date.now();
let diaConferido = hoje();
async function conferir(intervalo = CONFERIR_A_CADA) {
  avisarRobo();
  if (document.hidden || !navigator.onLine || Date.now() - conferidoEm < intervalo) return;
  conferidoEm = Date.now();
  const virouODia = hoje() !== diaConferido;
  diaConferido = hoje();
  const chegaram = await sincronizar().catch(() => false);
  if (!chegaram && !virouODia) return;
  if (chegaram) {
    esquecerAoVivo();
    esquecerBusca();
  }
  avisarRobo();
  abrirComRecado(aberta);
}

/* ---------- versão do código ---------- */
/** O robô põe o código numa pasta com a impressão dele e escreve no índice qual é a atual. */
const MINHA_PASTA = /\/(a\/[0-9a-f]{8})\//.exec(import.meta.url)?.[1];
const codigoMudou = () => Boolean(MINHA_PASTA) && oIndice().codigo !== MINHA_PASTA;

/* ---------- arranque ---------- */
/** A versão 1 guardava tudo no navegador. O que ainda interessa hoje vem do robô. */
function apagarVersao1() {
  try {
    indexedDB.deleteDatabase('a735');
  } catch {
    // sem armazenamento, não há o que apagar
  }
}

async function iniciar() {
  iniciarEstado();
  lerMinhas();
  iniciarValidacao();
  if (!usarEmbutido()) {
    try {
      await sincronizar();
    } catch {
      $('titulo').textContent = 'Não consegui carregar os dados do site';
      $('resumo').textContent = 'Confira a internet e recarregue a página.';
      return;
    }
  }
  lerRecentes();
  const { repo } = oIndice();
  if (repo) {
    $('rodape-gh').hidden = false;
    $('rodape-gh').querySelector('a').href = `https://github.com/${repo}`;
  }

  addEventListener('hashchange', rotear);
  document.querySelector('.pular').onclick = (e) => {
    e.preventDefault(); // "#conteudo" não é uma aba
    $('conteudo').focus();
  };
  document.querySelectorAll('[data-fecha]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
  $('abrir-importar').onclick = async () => (await import('./importar.js')).abrir({ aoMudar: atualizar, periodo: periodoAtual });

  const refazer = () => abas[aberta].redesenhar?.();
  iniciarModulos(refazer);
  avisarRobo();
  rotear();
  rolagemAcessivel();

  let largura = innerWidth;
  let pedido = 0;
  addEventListener('resize', () => {
    // no celular a barra do navegador muda a altura a toda hora: só a largura importa
    if (innerWidth === largura) return;
    largura = innerWidth;
    cancelAnimationFrame(pedido);
    pedido = requestAnimationFrame(refazer);
  });
  iniciarTema($('tema'));
  aoMudarTema(refazer);
  document.fonts?.ready.then(refazer); // os números dentro das faixas são desenhados com a fonte do site

  document.addEventListener('visibilitychange', () => {
    // saiu versão nova do site: troca enquanto ninguém está olhando
    if (document.hidden && codigoMudou()) location.reload();
    else conferir(AO_VOLTAR);
  });
  addEventListener('online', () => conferir(0));
  setInterval(() => conferir(), CONFERIR_A_CADA);
  navigator.serviceWorker?.addEventListener('message', (ev) => ev.data === 'chegou' && conferir(0));

  // o que não é urgente fica para quando a página estiver parada
  (window.requestIdleCallback || setTimeout)(async () => {
    apagarVersao1();
    if (!('serviceWorker' in navigator)) return;
    await navigator.serviceWorker.register('sw.js').catch(() => {});
    // a página já veio com um índice de até 10 minutos atrás: confere se há mais novo
    conferidoEm = 0;
    await conferir();
    if (codigoMudou()) return recarregar(); // o navegador abriu uma página velha
    await limparCaixa(new URL('..', import.meta.url).pathname).catch(() => {});
    if (window.Notification?.permission === 'granted') await (await import('./notificacoes.js')).vigiar().catch(() => {});
  });
}
iniciar();
