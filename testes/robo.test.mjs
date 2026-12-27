import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { MODELOS } from '../site/js/config.js';
import { expandir } from '../site/js/pacote.js';
import { deIso } from '../site/js/tempo.js';
import { combinar } from '../robo/combina.mjs';
import { prepararPagina } from '../robo/montar.mjs';
import { juntar } from '../robo/observacoes.mjs';

test('o arquivo oficial corrige; o CSV enviado à mão só preenche', () => {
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
  const nd = 200;
  const d0 = deIso('2024-01-01');
  const real = Float32Array.from({ length: nd }, (_, i) => 30 + 3 * Math.sin(i / 9));
  const ruido = (i, k) => (((i * 7919 + k * 104729) % 101) / 50 - 1) * (k + 1) * 0.6; // o modelo k erra proporcionalmente a k+1
  const nomes = ['a', 'b', 'c', 'd', 'e'];
  const F = () => ({
    max: Array.from({ length: 8 }, () =>
      Object.fromEntries(nomes.map((m, k) => [m, Float32Array.from(real, (x, i) => x + 1 + ruido(i, k))])),
    ),
  });
  const montar = (est) => {
    const f = F();
    const prox = [{ max: Object.fromEntries(nomes.map((m) => [m, 33])), min: {} }];
    return combinar({
      d0,
      nd,
      F: { max: f.max, min: f.max },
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
  assert.ok(Math.abs(A.prox[0].max.v - 32) < 0.3, 'tira o viés de +1');
  // estragar as medições dos últimos 20 dias não pode mudar o que foi simulado antes disso
  const outro = real.slice().fill(0, nd - 20);
  assert.deepEqual(montar(outro).serie.max[1].slice(0, nd - 20), A.serie.max[1].slice(0, nd - 20));
});

/* O robô inteiro, com um Open-Meteo de mentira, numa pasta temporária. */
const horas = (de, ate) => {
  const [a, b] = [Date.parse(`${de}T03:00Z`) / 36e5, Date.parse(`${ate}T03:00Z`) / 36e5 + 24];
  return Array.from({ length: b - a }, (_, i) => a + i);
};
function openMeteoFalso(pedido, resposta) {
  const url = new URL(pedido.url, 'http://x');
  const q = Object.fromEntries(url.searchParams);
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
  const servidor = createServer(openMeteoFalso).listen(0);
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
    const env = {
      ...process.env,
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
    assert.match(stdout, /11 de 11 modelos/);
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
