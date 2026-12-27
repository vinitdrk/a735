// Janela das medições. Elas chegam sozinhas; um CSV só serve para tapar buraco, pela pasta inmet no GitHub ou só neste navegador.
import { N_COLUNAS } from './config.js';
import { carregarMedicoes, esquecerMinhas, importar, medido, oIndice, temMinhas } from './dados.js';
import { decodificar, dentroDosLimites, lerINMET, lerNumero } from './inmet.js';
import { existe, numero, paraPlanilha, plural } from './numeros.js';
import { $, baixar } from './pagina.js';
import { FUSO, diaCurto, diaDe, horaCurta, inicioDoDia, iso } from './tempo.js';

let aoMudar = () => {};
let periodo = () => ({ a: 0, b: 0 });
const recado = (texto) => ($('im-msg').textContent = texto);

export function abrir(op) {
  ({ aoMudar, periodo } = op);
  const { repo } = oIndice();
  const temRepo = /^[\w.-]+\/[\w.-]+$/.test(repo);
  $('im-gh').hidden = $('im-link').hidden = !temRepo;
  if (temRepo) $('im-link').href = `https://github.com/${repo}/upload/main/inmet`;
  else $('im-local').open = true;
  $('im-esquecer').hidden = !temMinhas();
  recado('');
  $('importar').showModal();
}

async function receber(textos) {
  const partes = [];
  let algumaNova = false;
  for (const texto of textos) {
    try {
      const { leituras, faltando } = lerINMET(texto);
      const limpas = leituras.map(([h, v]) => [h, dentroDosLimites(v)]);
      const novas = await importar(limpas);
      algumaNova ||= novas > 0;
      const [de, ate] = [limpas[0][0], limpas.at(-1)[0]].map((h) => diaCurto(diaDe(h)));
      partes.push(
        `${numero(limpas.length, 0)} ${plural(limpas.length, 'hora lida', 'horas lidas')}, ${de === ate ? `de ${de}` : `de ${de} a ${ate}`}.` +
          (novas
            ? ` ${numero(novas, 0)} ${plural(novas, 'trouxe', 'trouxeram')} algo que o site ainda não tinha.`
            : ' O site já tinha todas.') +
          (faltando.length ? ` O arquivo veio sem ${faltando.join(', ')}.` : ''),
      );
    } catch (e) {
      partes.push(e.name === 'QuotaExceededError' ? 'O navegador não tem espaço para guardar tantas leituras.' : e.message);
    }
  }
  if (algumaNova) partes.push('Elas valem só neste navegador. Para valer em todos os aparelhos, envie o arquivo pelo GitHub.');
  recado(partes.join(' '));
  $('im-esquecer').hidden = !temMinhas();
  aoMudar();
}
const receberArquivos = async (lista) =>
  lista.length && receber(await Promise.all([...lista].map(async (f) => decodificar(await f.arrayBuffer()))));

$('im-arq').onchange = async (e) => {
  await receberArquivos(e.target.files);
  e.target.value = ''; // permite escolher o mesmo arquivo de novo
};
// solto fora da área, o navegador abriria o CSV no lugar do site
for (const tipo of ['dragover', 'drop']) $('importar').addEventListener(tipo, (e) => e.preventDefault());
$('im-solta').addEventListener('dragover', () => $('im-solta').classList.add('sobre'));
$('im-solta').addEventListener('dragleave', () => $('im-solta').classList.remove('sobre'));
$('im-solta').addEventListener('drop', (e) => {
  $('im-solta').classList.remove('sobre');
  receberArquivos(e.dataTransfer.files);
});
$('im-texto').oninput = (e) => {
  // só reage a texto colado: uma linha digitada pela metade não serve
  if (!e.target.value.includes('\n') && e.inputType !== 'insertFromPaste') return;
  const texto = e.target.value;
  e.target.value = '';
  receber([texto]);
};
$('im-form').onsubmit = async (e) => {
  e.preventDefault();
  const campos = new FormData(e.target);
  const hora = Math.floor(Date.parse(`${campos.get('hora')}Z`) / 36e5) - FUSO;
  const valores = dentroDosLimites(Array.from({ length: N_COLUNAS }, (_, c) => lerNumero(campos.get(String(c)) || '')));
  if (valores.every((x) => x === null)) return recado('Preencha pelo menos um valor possível.');
  const novas = await importar([[hora, valores]]);
  recado(
    novas ? `Leitura de ${horaCurta(hora)} guardada neste navegador.` : `O site já tem a medição oficial de ${horaCurta(hora)}.`,
  );
  if (novas) e.target.reset();
  $('im-esquecer').hidden = !temMinhas();
  aoMudar();
};
$('im-esquecer').onclick = () => {
  esquecerMinhas();
  $('im-esquecer').hidden = true;
  recado('Pronto. O site voltou a usar só o que o robô publicou.');
  aoMudar();
};

/** Todas as medidas da estação no período, no formato da tabela do INMET. */
$('im-baixar').onclick = async () => {
  const { a, b } = periodo();
  await carregarMedicoes(a, b + 1);
  const h0 = inicioDoDia(a);
  const n = (b - a + 1) * 24;
  // as unidades do INMET: o fator das variáveis converte para as da previsão, então é desfeito
  // prettier-ignore
  const colunas = [
    ['Temp. Ins. (C)', 't', 1], ['Umi. Ins. (%)', 'ur', 1], ['Pto Orvalho Ins. (C)', 'td', 1], ['Pressao Ins. (hPa)', 'p', 1],
    ['Vel. Vento (m/s)', 'v', 1 / 3.6], ['Raj. Vento (m/s)', 'raj', 1 / 3.6], ['Radiacao (KJ/m2)', 'rad', 3.6], ['Chuva (mm)', 'ch', 1],
  ].map(([titulo, v, k]) => ({ titulo, k, serie: medido(v, h0, n, false).valores }));
  const linhas = [];
  for (let i = 0; i < n; i++) {
    if (!colunas.some((c) => existe(c.serie[i]))) continue;
    const t = new Date((h0 + i) * 36e5).toISOString();
    linhas.push(
      [
        t.slice(0, 10).split('-').reverse().join('/'),
        `${t.slice(11, 13)}00`,
        ...colunas.map((c) => paraPlanilha(c.serie[i] * c.k)),
      ].join(';'),
    );
  }
  if (!linhas.length) return recado('A estação não mediu nada neste período.');
  baixar(
    `a735-medicoes-${iso(a)}-a-${iso(b)}.csv`,
    [['Data', 'Hora UTC', ...colunas.map((c) => c.titulo)].join(';'), ...linhas].join('\r\n'),
  );
};
