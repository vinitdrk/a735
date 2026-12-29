// Notificações de alerta no navegador, sem servidor: quem confere se há alerta novo é o próprio navegador, no sw.js.
// - Com o site aberto numa aba, mesmo escondida, a cada 10 minutos.
// - Instalado como aplicativo no Chrome ou no Edge, também fechado: o navegador acorda o sw.js umas duas vezes por dia.
// Para receber na hora com tudo fechado, o robô publica os alertas num canal do ntfy.sh (robo/notificar.mjs).
import { NOMES } from './avisos.js';
import { instalar, podeInstalar } from './instalar.js';
import { $ } from './pagina.js';

const CANAL = 'https://ntfy.sh/a735-jose-bonifacio-';
/** Os mesmos do sw.js, que também lê e escreve ali. */
const CAIXA = 'a735-notificacoes';
const ESTADO = 'estado.json';
const TAREFA = 'alertas';
const CONFERIR_A_CADA = 10 * 6e4;
/** O Chrome não acorda o site mais que duas vezes por dia. */
const COM_ELE_FECHADO = 12 * 36e5;

const temSuporte = () => 'Notification' in window && 'serviceWorker' in navigator && 'caches' in window;
const ehIphone = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);

async function lerEstado() {
  const copia = await (await caches.open(CAIXA)).match(ESTADO);
  return copia ? copia.json() : null;
}
const pedirAoSw = async (tipo) => (await navigator.serviceWorker.ready).active?.postMessage({ tipo });

/** @returns {Promise<boolean>} se o navegador aceitou conferir com o site fechado; só aceita de site instalado */
async function conferirFechado() {
  const registro = await navigator.serviceWorker.ready;
  if (!registro.periodicSync) return false;
  return registro.periodicSync.register(TAREFA, { minInterval: COM_ELE_FECHADO }).then(
    () => true,
    () => false,
  );
}

class Bloqueada extends Error {}
async function ligar(nivel) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Bloqueada();
  const antes = await lerEstado();
  const estado = { nivel, vistos: antes?.vistos ?? {} };
  await (await caches.open(CAIXA)).put(ESTADO, new Response(JSON.stringify(estado)));
  await pedirAoSw('comecar'); // guarda como visto o que já está na tela e mostra uma notificação de confirmação
  vigiar();
}
async function desligar() {
  await (await navigator.serviceWorker.ready).periodicSync?.unregister(TAREFA).catch(() => {});
  await (await caches.open(CAIXA)).delete(ESTADO);
}

let relogio = 0;
/** Mantém a conferência andando enquanto houver uma aba aberta. Chamada também quando a página abre. */
export async function vigiar() {
  if (!temSuporte() || Notification.permission !== 'granted' || !(await lerEstado())) return;
  await conferirFechado();
  clearInterval(relogio);
  relogio = setInterval(async () => (await lerEstado()) && navigator.onLine && pedirAoSw('conferir'), CONFERIR_A_CADA);
}

/* ---------- janela ---------- */
const BLOQUEADAS =
  'As notificações estão bloqueadas para este site. Libere nas permissões do site, ao lado do endereço, e tente de novo.';

async function situacao() {
  if (!temSuporte())
    return ehIphone()
      ? 'No iPhone, adicione antes o site à Tela de Início, pelo botão Compartilhar, e abra por lá.'
      : 'Este navegador não recebe notificações de sites.';
  const estado = await lerEstado();
  if (!estado || Notification.permission !== 'granted') return '';
  const nome = NOMES[estado.nivel - 1];
  return (await conferirFechado())
    ? `Ativadas a partir de ${nome}, também com o site fechado.`
    : `Ativadas a partir de ${nome}, enquanto o site estiver aberto numa aba.`;
}

async function mostrar(recado = '') {
  const pode = temSuporte();
  const estado = pode ? await lerEstado() : null;
  const ligada = Boolean(estado) && Notification.permission === 'granted';
  if (estado) $('no-nivel').value = estado.nivel;
  $('no-ligar').hidden = !pode;
  $('no-ligar').textContent = ligada ? 'Salvar' : 'Ativar';
  $('no-desligar').hidden = !ligada;
  $('no-instalar').hidden = !podeInstalar();
  mudarCanal();
  $('no-msg').textContent = recado || (await situacao());
}
const mudarCanal = () => ($('no-canal').href = CANAL + $('no-nivel').value);

async function tentar(acao, certo = '') {
  $('no-ligar').disabled = $('no-desligar').disabled = true;
  let recado = certo;
  try {
    await acao();
  } catch (e) {
    recado = e instanceof Bloqueada ? BLOQUEADAS : `Não deu certo. ${e.message}`;
  }
  $('no-ligar').disabled = $('no-desligar').disabled = false;
  await mostrar(recado);
}

export async function abrir() {
  $('notificar').showModal();
  await mostrar();
}

$('no-nivel').onchange = mudarCanal;
$('no-ligar').onclick = () => tentar(() => ligar(Number($('no-nivel').value)));
$('no-desligar').onclick = () => tentar(desligar, 'Desativadas neste navegador.');
$('no-instalar').onclick = async () => {
  await instalar();
  await mostrar();
};
