import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { MODELOS, WN3 } from '../site/js/config.js';
import { expandir } from '../site/js/pacote.js';
import { deIso } from '../site/js/tempo.js';
import { combinar } from '../robo/combina.mjs';
import { prepararPagina } from '../robo/montar.mjs';
import { juntar } from '../robo/observacoes.mjs';
import { DA_A735, comData } from './mensagens.mjs';

test('o arquivo oficial corrige; o resto só preenche', () => {
  const leitura = (t, u = null) => [t, null, null, u, null, null, null, null, null, null, null];
  const obs = new Map([[1, leitura(20)]]);
  assert.equal(juntar(obs, 1, leitura(25, 60), false), true);
  assert.deepEqual(obs.get(1).slice(0, 4), [20, null, null, 60]);
  assert.equal(juntar(obs, 1, leitura(21), true), true);
  assert.deepEqual(obs.get(1).slice(0, 4), [21, null, null, 60], 'vazio não apaga a umidade');
  assert.equal(juntar(obs, 1, leitura(21, 60), true), false, 'nada mudou');
  assert.equal(juntar(obs, 2, leitura(99), false), false, 'fora do limite físico');
  assert.equal(obs.has(2), false);
});

test('a página aponta para a pasta do código e leva o índice', () => {
  const html =
    '<link href="estilo.css"><script src="js/app.js"></script><img src="icones/a.png"><script id="indice" type="application/json"></script>';
  const pronta = prepararPagina(html, 'a/12345678', { x: '</script>' });
  assert.match(pronta, /href="a\/12345678\/estilo\.css"/);
  assert.match(pronta, /src="a\/12345678\/js\/app\.js"/);
  assert.match(pronta, /src="icones\/a\.png"/);
  assert.deepEqual(JSON.parse(/<script id="indice"[^>]*>([^<]*)</.exec(pronta)[1]), { x: '</script>' });
});

test('a combinada não olha o futuro e dá mais peso a quem erra menos', () => {
  const nd = 500;
  const d0 = deIso('2024-01-01');
  const real = Float32Array.from({ length: nd }, (_, i) => 30 + 3 * Math.sin(i / 9));
  const ruido = (i, k) => (((i * 7919 + k * 104729) % 101) / 50 - 1) * (k + 1) * 0.6; // o modelo k erra proporcionalmente a k+1
  const nomes = ['a', 'b', 'c', 'd', 'e'];
  const F = () => ({
    max: Array.from({ length: 8 }, () =>
      Object.fromEntries(nomes.map((m, k) => [m, Float32Array.from(real, (x, i) => x + 1 + ruido(i, k))])),
    ),
  });
  const tempo = (i) => ({ chuva: (i % 5) / 5, sol: 200 + (i % 7) * 10, orvalho: 12 + (i % 11), vento: 5 + (i % 3) });
  const montar = (est) => {
    const f = F();
    const prox = [{ max: Object.fromEntries(nomes.map((m) => [m, 33])), min: {}, tempo: tempo(3) }];
    return combinar({
      d0,
      nd,
      F: { max: f.max, min: f.max },
      tempo: Array.from({ length: 8 }, () => Array.from({ length: nd }, (_, i) => tempo(i))),
      est: { max: est, min: est },
      era: { max: real, min: real },
      hoje: nd,
      prox,
      emitidas: { max: {}, min: {} },
    });
  };
  const A = montar(real);
  const pesos = nomes.map((m) => A.prox[0].max.m[m][1]);
  assert.ok(pesos[0] > pesos[1] && pesos[1] > pesos[2] && pesos[2] > pesos[4], pesos.join());
  const { v, ajuste } = A.prox[0].max;
  assert.ok(Number.isFinite(ajuste), 'com 500 dias já ajusta pelo tempo previsto');
  assert.ok(Math.abs(v - ajuste - 32) < 0.3, 'a média tira o viés de +1');
  // estragar as medições dos últimos 20 dias só pode mexer nas previsões feitas depois do primeiro deles
  const B = montar(real.slice().fill(0, nd - 20));
  for (const l of [0, 1, 7]) {
    const feitasAntes = nd - 20 + l + 1;
    assert.deepEqual(B.serie.max[l].slice(0, feitasAntes), A.serie.max[l].slice(0, feitasAntes), `${l} dias antes`);
    assert.notDeepEqual(B.serie.max[l], A.serie.max[l]);
  }
});

test('modelo de rodada curta pesa pela antecedência mais próxima que ele tem', () => {
  const nd = 120;
  const real = new Float32Array(nd).fill(30);
  const nomes = ['a', 'b', 'c', 'd', 'curto'];
  // o curto acerta quase tudo no próprio dia, erra muito com 1 dia e não tem previsões com 2
  const erroDe = (m, l) => (m === 'curto' ? [0.3, 3][l] : 1);
  const F = Array.from({ length: 8 }, (_, l) =>
    Object.fromEntries(
      nomes.filter((m) => m !== 'curto' || l < 2).map((m) => [m, real.map((x, i) => x + (i % 2 ? 1 : -1) * erroDe(m, l))]),
    ),
  );
  const tempo = { chuva: 0, sol: 200, orvalho: 12, vento: 8 };
  const prox = Array.from({ length: 3 }, () => ({ max: Object.fromEntries(nomes.map((m) => [m, 30])), min: {}, tempo }));
  const { prox: saida } = combinar({
    d0: deIso('2024-01-01'),
    nd,
    F: { max: F, min: F },
    tempo: Array.from({ length: 8 }, () => Array(nd).fill(tempo)),
    est: { max: real, min: real },
    era: null,
    hoje: nd,
    prox,
    emitidas: { max: {}, min: {} },
  });
  const [, peso, , , emprestado] = saida[2].max.m.curto;
  assert.equal(emprestado, 1);
  assert.ok(peso <= 4, `peso ${peso}% com 2 dias`);
  assert.ok(saida[0].max.m.curto[1] > 50, 'no próprio dia ele manda');
});

/* O robô inteiro, com uma internet de mentira, numa pasta temporária. */
const horas = (de, ate) => {
  const [a, b] = [Date.parse(`${de}T03:00Z`) / 36e5, Date.parse(`${ate}T03:00Z`) / 36e5 + 24];
  return Array.from({ length: b - a }, (_, i) => a + i);
};
const TRANSMITIDAS = horas('2024-01-20', '2024-01-20').slice(0, 10);
function internetFalsa(pedido, resposta) {
  const url = new URL(pedido.url, 'http://x');
  const q = Object.fromEntries(url.searchParams);
  if (q.prefix) {
    const nome = (h) => `${q.prefix}${new Date(h * 36e5).toISOString().slice(0, 13).replace(/-/g, '')}0000.bufr4`;
    const entradas = TRANSMITIDAS.map((h) => `<Contents><Key>${nome(h)}</Key><LastModified>2024</LastModified></Contents>`);
    return resposta.end(entradas.join(''));
  }
  const mensagem = /_(\d{4})(\d\d)(\d\d)T(\d\d)0000\.bufr4$/.exec(url.pathname);
  if (mensagem) {
    const [, ano, mes, dia, hora] = mensagem.map(Number);
    return resposta.end(comData(DA_A735, Date.UTC(ano, mes - 1, dia, hora) / 36e5));
  }
  let corpo;
  if (url.pathname.endsWith('meta.json')) corpo = { last_run_initialisation_time: Date.parse('2024-01-20T06:00Z') / 1e3 };
  else if (q.daily) corpo = { daily: { time: ['1991-01-01'], ...Object.fromEntries(q.daily.split(',').map((v) => [v, [1]])) } };
  else {
    const k = q.models === 'era5_seamless' ? 0 : MODELOS.findIndex((m) => m.id === q.models) / 4;
    const H = horas(q.start_date, q.end_date);
    corpo = {
      hourly: {
        time: H.map((h) => h * 3600),
        ...Object.fromEntries(
          q.hourly.split(',').map((v) => [v, H.map((h) => +(20 + k + 8 * Math.sin((h % 24) / 4)).toFixed(1))]),
        ),
      },
    };
  }
  resposta.setHeader('content-type', 'application/json').end(JSON.stringify(corpo));
}

test('o robô inteiro: coleta, grava e monta um site coerente', { timeout: 120e3 }, async () => {
  const pasta = await mkdtemp(join(tmpdir(), 'a735-'));
  const servidor = createServer(internetFalsa).listen(0);
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    for (const p of ['robo', 'site', 'package.json']) await cp(p, join(pasta, p), { recursive: true });
    await mkdir(join(pasta, 'inmet'));
    const csv = horas('2023-12-20', '2024-01-19').map((h) => {
      const t = new Date(h * 36e5).toISOString();
      return `${t.slice(8, 10)}/${t.slice(5, 7)}/${t.slice(0, 4)};${t.slice(11, 13)}00;21,5;22,0;21,0;60`;
    });
    await writeFile(
      join(pasta, 'inmet/tabela.csv'),
      `Data;Hora UTC;Temp. Ins. (C);Temp. Max. (C);Temp. Min. (C);Umi. Ins. (%)\n${csv.join('\n')}`,
    );
    // o histórico inteiro da estação, no tamanho de verdade: conta que só funciona com lista curta tem de falhar aqui
    await mkdir(join(pasta, 'dados/obs'), { recursive: true });
    const antigas = horas('2008-01-01', '2023-12-19').map((h) => [h, 25, 26, 24, 60, 17, 966, 2, 90, 5, null, null]);
    await writeFile(join(pasta, 'dados/obs/2008.json'), JSON.stringify(antigas));
    // um modelo que entrou agora na lista e os dias antigos, que já estavam completos sem ele
    const novo = MODELOS.at(-1).id;
    await mkdir(join(pasta, 'dados/dias'), { recursive: true });
    const conhecidos = Object.fromEntries(MODELOS.slice(0, -1).map((m) => [m.id, '2024-01-01']));
    await writeFile(join(pasta, 'dados/modelos.json'), JSON.stringify(conhecidos));
    for (let d = 1; d <= 16; d++)
      await writeFile(join(pasta, `dados/dias/2024-01-${String(d).padStart(2, '0')}.json`), JSON.stringify({ em: 1e6, v: {} }));
    const env = {
      ...process.env,
      WIS_BASE: base,
      OM_BASE: base,
      ENS_BASE: base,
      ERA_BASE: base,
      SEM_INMET: '1',
      SEM_ESPERA: '1',
      AGORA: '2024-01-20T13:30Z',
      GITHUB_REPOSITORY: 'eu/a735',
      GITHUB_ACTIONS: '',
    };
    const { stdout } = await promisify(execFile)('node', ['robo/robo.mjs'], { cwd: pasta, env });
    assert.match(stdout, new RegExp(`${MODELOS.length} de ${MODELOS.length} modelos`));
    assert.match(stdout, /transmitidas pela A735: 10 horas novas/);
    assert.doesNotMatch(stdout, /::warning|::error/);

    const ler = async (nome) => JSON.parse(await readFile(join(pasta, '_site/dados', nome), 'utf8'));
    const indice = await ler('indice.json');
    // tudo o que o índice promete existe
    for (const [nome, x] of Object.entries(indice.arquivos)) {
      if (typeof x === 'string') await ler(`${nome}.${x}.json`);
      else
        for (const [mes, marca] of Object.entries(x))
          for (const l of nome === 'obs' ? [''] : [0, 1, 7].map((a) => `-${a}`)) await ler(`${nome}/${mes}${l}.${marca}.json`);
    }
    const jan = await ler(`temperature_2m/2024-01-0.${indice.arquivos.temperature_2m['2024-01']}.json`);
    assert.deepEqual(Object.keys(jan.d).sort(), MODELOS.map((m) => m.id).sort());
    const obs = await ler(`obs/2024-01.${indice.arquivos.obs['2024-01']}.json`);
    const temp = expandir(obs.medido[0].v, obs.medido[0].e);
    assert.equal(temp[0], 21.5);
    assert.equal(temp[TRANSMITIDAS[9] - obs.t0], 34.9, 'a leitura transmitida entra sem CSV');
    assert.equal(indice.obsAte, TRANSMITIDAS[9]);
    // dias distantes: na antecedência de 1 dia, o WeatherNext 3 e a combinada repetem a previsão de agora
    const doMes = async (l) => {
      const M = JSON.parse(
        await readFile(join(pasta, `_site/dados/temperature_2m/2024-01-${l}.${indice.arquivos.temperature_2m['2024-01']}.json`)),
      );
      return expandir(M.d[WN3], M.escala).slice(24 * 24, 25 * 24); // 25 de janeiro, daqui a 5 dias
    };
    assert.ok((await doMes(0)).some(Number.isFinite));
    assert.deepEqual(await doMes(1), await doMes(0));
    // sem 7 dias de histórico não há combinada nem estendida, e os dias distantes não entram nas previsões do ranking
    const { prox, longe } = await ler(`previsao.${indice.arquivos.previsao}.json`);
    assert.deepEqual([prox.length, prox[1].max, longe], [8, null, []]);
    assert.equal(indice.arquivos.temperature_2m['2024-02'], undefined);
    // do 10º ao 15º dia só entram os modelos que chegam lá, e só da rodada atual
    const codigo = `
      import { coletarLonge, proximosDias } from './robo/previsoes.mjs';
      const hoje = ${deIso('2024-01-20')};
      await coletarLonge(hoje, {});
      const dias = await proximosDias(hoje, { horas: {} }, new Set(['gfs_seamless', 'icon_seamless']));
      console.log(JSON.stringify(dias.map((d) => [Object.keys(d.max), Object.keys(d.mm)])));`;
    const saida = await promisify(execFile)('node', ['--input-type=module', '-e', codigo], { cwd: pasta, env });
    const dias = JSON.parse(saida.stdout);
    assert.equal(dias.length, 15);
    for (const dia of dias.slice(9)) assert.deepEqual(dia, [['gfs_seamless'], ['gfs_seamless']]);
    const completado = JSON.parse(await readFile(join(pasta, 'dados/dias/2024-01-10.json'), 'utf8'));
    assert.deepEqual(Object.keys(completado.v.temperature_2m), [novo], 'o modelo novo ganha os dias antigos');
    assert.equal(JSON.parse(await readFile(join(pasta, 'dados/modelos.json'), 'utf8'))[novo], '2024-01-01');
    assert.equal(indice.ate, deIso('2024-01-27'));
    // depois de amanhã em diante, a previsão do próprio dia vai para o site mas não para o repositório
    const depois = JSON.parse(await readFile(join(pasta, 'dados/dias/2024-01-24.json'), 'utf8'));
    assert.deepEqual(Object.keys(depois.v.temperature_2m.icon_seamless), ['1', '2', '3', '4', '5', '6', '7']);
    assert.equal(expandir(jan.d.icon_seamless, jan.escala).at(-24 * 4) > 0, true);
    const html = await readFile(join(pasta, '_site/index.html'), 'utf8');
    const app = /src="(a\/[0-9a-f]{8}\/js\/app\.js)"/.exec(html)[1];
    await readFile(join(pasta, '_site', app));
    assert.ok((await readdir(join(pasta, '_site'))).includes('sw.js'));
  } finally {
    servidor.close();
    await rm(pasta, { recursive: true, force: true });
  }
});
