import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { mensagem, novidades } from '../robo/notificar.mjs';
import { resumir } from '../robo/passados.mjs';
import { deIso } from '../site/js/tempo.js';

const D0 = deIso('2026-01-01');
const HOJE = deIso('2026-03-01');
const nd = HOJE - D0;
const real = () => {
  const cheia = (x) => Array(nd).fill(x);
  return {
    max: cheia(33),
    min: cheia(20),
    umidade: cheia(40),
    rajada: cheia(20),
    mm: cheia(0),
    mmEra: cheia(0),
    forte: cheia(false),
    temporal: cheia(false),
    normal: () => [32, 20],
  };
};
const dia = (texto) => deIso(`2026-${texto}`);

test('junta os dias seguidos de um alerta e diz com quanta antecedência ele saiu', () => {
  const r = real();
  for (const [d, max] of [
    ['02-10', 38],
    ['02-11', 38.6],
    ['02-12', 35],
  ])
    r.max[dia(d) - D0] = max;
  const calor = (nivel, de, ate, mais = {}) => ({ tipo: 'calor', nivel, de, ate, ...mais });
  const livro = new Map([
    [dia('02-08'), { r: 1, a: [calor(1, 2, 3)] }],
    [dia('02-09'), { r: 1, a: [calor(1, 1, 3)] }],
    [dia('02-10'), { r: 1, a: [calor(2, 0, 2, { dias: 3 })] }],
    [dia('02-11'), { a: [calor(3, 0, 1, { dias: 6 })] }],
    [dia('02-12'), { a: [calor(1, 0, 0, { depois: true })] }],
    [dia('02-20'), { a: [calor(1, 0, 0)] }],
  ]);
  const [novo, velho] = resumir(livro, { hoje: HOJE, d0: D0, real: r });
  assert.deepEqual([velho.de, velho.ate, velho.nivel, velho.dias, velho.antes], ['2026-02-10', '2026-02-12', 3, 6, 2]);
  assert.deepEqual([velho.medido, velho.certos, velho.conferidos], [38.6, 3, 3], 'no fim da onda basta seguir quente');
  assert.equal(velho.refeito, true);
  assert.deepEqual([novo.certos, novo.conferidos, novo.antes, novo.refeito], [0, 1, 0, undefined]);
});

test('a cor é a que o site publicou, não a dos dias refeitos', () => {
  const calor = (nivel) => [{ tipo: 'calor', nivel, de: 0, ate: 3 }];
  const nivelDe = (...dias) => {
    const livro = new Map(dias.map((x, i) => [dia('02-10') + i, x]));
    return resumir(livro, { hoje: HOJE, d0: D0, real: real() })[0].nivel;
  };
  assert.equal(nivelDe({ r: 1, a: calor(2) }, { r: 1, a: calor(4) }, { a: calor(3) }, { a: calor(2) }), 3);
  assert.equal(nivelDe({ a: calor(3) }, { r: 1, a: calor(4) }), 3);
  assert.equal(nivelDe({ r: 1, a: calor(2) }, { r: 1, a: calor(4) }), 4, 'sem nenhum publicado, vale o refeito');
});

test('chuva de um dia e acumulada são o mesmo alerta, conferido pela soma do período', () => {
  const r = real();
  for (const d of ['02-10', '02-11', '02-12']) r.mm[dia(d) - D0] = 20;
  const livro = new Map([
    [dia('02-09'), { a: [{ tipo: 'chuva', nivel: 1, de: 1, ate: 1 }] }],
    [dia('02-10'), { a: [{ tipo: 'acumulado', nivel: 2, de: 0, ate: 2 }] }],
  ]);
  const [chuva] = resumir(livro, { hoje: HOJE, d0: D0, real: r });
  assert.deepEqual([chuva.tipo, chuva.antes, chuva.somados, chuva.medido, chuva.certos], ['acumulado', 1, 3, 60, 1]);
});

/* ---------- notificações ---------- */
const alerta = (tipo, nivel, de, ate) => ({
  tipo,
  nivel,
  de: `2026-${de}`,
  ate: `2026-${ate}`,
  nome: 'Alerta',
  titulo: 'x',
  texto: 'y',
});
const T = dia('02-10');

test('notifica alerta novo ou que subiu de nível, uma vez só', () => {
  const um = novidades([alerta('calor', 2, '02-10', '02-12')], {}, T);
  assert.equal(um.novos.length, 1);
  const igual = novidades([alerta('calor', 2, '02-10', '02-13'), alerta('calor', 1, '02-14', '02-15')], um.avisados, T + 1);
  assert.equal(igual.novos.length, 0, 'a onda esticou e ganhou os dias do fim: é o mesmo alerta');
  assert.deepEqual(igual.avisados.calor, { ate: '2026-02-15', nivel: 2, lembrar: false });
  assert.equal(novidades([alerta('calor', 3, '02-11', '02-12')], igual.avisados, T).novos.length, 1);
});

test('sumir por uma rodada não faz o alerta notificar de novo; semanas depois, sim', () => {
  const { avisados } = novidades([alerta('chuva', 1, '02-10', '02-10')], {}, T);
  const vazio = novidades([], avisados, T).avisados;
  assert.equal(novidades([alerta('acumulado', 1, '02-10', '02-12')], vazio, T).novos.length, 0);
  assert.equal(novidades([alerta('chuva', 1, '02-25', '02-25')], vazio, dia('02-24')).novos.length, 1);
});

test('alerta distante espera chegar a 3 dias', () => {
  const longe = [alerta('frio', 2, '02-14', '02-14')];
  assert.equal(novidades(longe, {}, T).novos.length, 0);
  assert.equal(novidades(longe, {}, T + 1).novos.length, 1);
});

test('a mensagem do canal diz quando o alerta começa', () => {
  const m = mensagem({ ...alerta('frio', 3, '02-12', '02-13'), nome: 'Alerta grave', titulo: 'Frio fora do normal' }, 2, T);
  assert.match(m.topic, /-2$/);
  assert.equal(m.title, 'Alerta grave: Frio fora do normal');
  assert.equal(m.message, 'José Bonifácio, 12/2 a 13/2. Ainda não está em vigor: começa em 2 dias. y Automático, não oficial.');
  assert.equal(m.priority, 4);
});

test('o sw.js usa a mesma regra, a partir do nível que a pessoa escolheu', () => {
  const agora = (T * 24 + 3 + 12) * 36e5; // meio-dia de Brasília
  const relogio = class extends Date {
    static now = () => agora;
  };
  const cena = { self: { addEventListener() {} }, caches: {}, location: {}, Date: relogio };
  vm.runInNewContext(`${readFileSync('site/sw.js', 'utf8')}\nself.novidades = novidades;`, cena);
  const estado = { nivel: 2, vistos: {} };
  const lista = [
    alerta('calor', 2, '02-10', '02-12'),
    alerta('temporal', 1, '02-10', '02-10'),
    alerta('frio', 3, '02-14', '02-14'),
  ];
  assert.deepEqual(
    Array.from(cena.self.novidades(lista, estado), (a) => a.tipo),
    ['calor'],
  );
  assert.equal(cena.self.novidades(lista, estado).length, 0);
  assert.equal(cena.self.novidades([alerta('calor', 3, '02-11', '02-12')], estado).length, 1);
});

test('na véspera vem um lembrete, uma vez só, no robô e no navegador', () => {
  let [dia, hora] = [T, 12];
  const relogio = class extends Date {
    static now = () => (dia * 24 + 3 + hora) * 36e5;
  };
  const cena = { self: { addEventListener() {} }, caches: {}, location: {}, Date: relogio };
  vm.runInNewContext(`${readFileSync('site/sw.js', 'utf8')}\nself.novidades = novidades;`, cena);
  const estado = { nivel: 1, vistos: {} };
  let avisados = {};
  /** 'novo' ou 'lembrete' de cada alerta notificado; os dois caminhos têm de concordar. */
  const passar = (d, h, ...lista) => {
    [dia, hora] = [T + d, h];
    const robo = novidades(lista, avisados, dia, hora);
    avisados = robo.avisados;
    const tipos = (novos) => Array.from(novos, (a) => (a.lembrete ? 'lembrete' : 'novo'));
    assert.deepEqual(tipos(cena.self.novidades(lista, estado)), tipos(robo.novos));
    return tipos(robo.novos);
  };
  const chuva = alerta('temporal', 1, '02-13', '02-14');
  assert.deepEqual(passar(0, 12, chuva), ['novo']);
  assert.deepEqual(passar(1, 12, chuva), []);
  assert.deepEqual(passar(2, 2, chuva), [], 'de madrugada não');
  assert.deepEqual(passar(2, 8, chuva), ['lembrete']);
  assert.deepEqual(passar(2, 18, chuva), []);
  assert.deepEqual(passar(3, 8, chuva), []);
  // avisado já na véspera: o próprio aviso basta. E a onda em vigor não lembra da fase seguinte dela
  assert.deepEqual(passar(5, 8, alerta('calor', 2, '02-16', '02-17')), ['novo']);
  assert.deepEqual(passar(6, 8, alerta('calor', 2, '02-16', '02-17'), alerta('calor', 1, '02-18', '02-19')), []);
  assert.deepEqual(passar(7, 8, alerta('calor', 2, '02-17', '02-17'), alerta('calor', 1, '02-18', '02-19')), []);
  const texto = mensagem({ ...alerta('temporal', 1, '02-11', '02-11'), lembrete: true }, 1, T);
  assert.equal(texto.title, 'Começa amanhã: x (Alerta)');
  assert.doesNotMatch(texto.message, /em vigor/);
});
