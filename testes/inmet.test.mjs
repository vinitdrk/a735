import test from 'node:test';
import assert from 'node:assert/strict';
import { decodificar, dentroDosLimites, lerINMET, lerNumero } from '../site/js/inmet.js';

const hora = (texto) => Date.parse(`${texto}:00Z`) / 36e5;

const TABELA =
  '"Data";"Hora (UTC)";"Temp. Ins. (C)";"Temp. Max. (C)";"Temp. Min. (C)";"Umi. Ins. (%)";"Umi. Max. (%)";"Umi. Min. (%)";"Pto Orvalho Ins. (C)";"Pto Orvalho Max. (C)";"Pto Orvalho Min. (C)";"Pressao Ins. (hPa)";"Pressao Max. (hPa)";"Pressao Min. (hPa)";"Vel. Vento (m/s)";"Dir. Vento (m/s)";"Raj. Vento (m/s)";"Radiacao (KJ/m²)";"Chuva (mm)"\n' +
  '"26/12/2026";"0300";"25,8";"29,1";"25,7";"71,0";"71,0";"58,0";"20,1";"21,4";"18,3";"963,7";"964,9";"963,7";"3,0";"139,0";"8,2";"1000,5";"0,4"\n';

test('tabela do site do INMET', () => {
  const { leituras, faltando } = lerINMET(TABELA);
  assert.deepEqual(leituras, [[hora('2026-12-26T03:00'), [25.8, 29.1, 25.7, 71, 20.1, 963.7, 3, 139, 8.2, 1000.5, 0.4]]]);
  assert.deepEqual(faltando, []);
});

const ANUAL =
  'REGIAO:;SE\nUF:;SP\nESTACAO:;JOSE BONIFACIO\nCODIGO (WMO):;A735\n' +
  'Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);PRESSAO ATMOSFERICA AO NIVEL DA ESTACAO, HORARIA (mB);PRESSÃO ATMOSFERICA MAX.NA HORA ANT. (AUT) (mB);RADIACAO GLOBAL (Kj/m²);TEMPERATURA DO AR - BULBO SECO, HORARIA (°C);TEMPERATURA DO PONTO DE ORVALHO (°C);TEMPERATURA MÁXIMA NA HORA ANT. (AUT) (°C);TEMPERATURA MÍNIMA NA HORA ANT. (AUT) (°C);UMIDADE RELATIVA DO AR, HORARIA (%);VENTO, DIREÇÃO HORARIA (gr) (° (gr));VENTO, RAJADA MAXIMA (m/s);VENTO, VELOCIDADE HORARIA (m/s);\n' +
  '2026/12/10;1500 UTC;,2;964,1;964,7;2500,4;31,2;20,5;31,9;30,1;53;120;7,3;2,1;\n' +
  '2026/12/10;1600 UTC;-9999;;;;;;;;;;;;\n';

test('arquivo anual, em outra ordem de colunas e com falhas', () => {
  const { leituras } = lerINMET(ANUAL);
  assert.deepEqual(leituras, [[hora('2026-12-10T15:00'), [31.2, 31.9, 30.1, 53, 20.5, 964.1, 2.1, 120, 7.3, 2500.4, 0.2]]]);
});

test('texto colado, com tabulação e sem cabeçalho aproveitável', () => {
  const { leituras, faltando } = lerINMET(
    '05/12/2026\t0300\t24,3\t25,5\t24,2\t90,0\t91,0\t85,0\t22,5\t22,9\t22,4\t964,1\t964,7\t964,0\t1,4\t155,0\t5,7\t\t0,2',
  );
  assert.deepEqual(leituras, [[hora('2026-12-05T03:00'), [24.3, 25.5, 24.2, 90, 22.5, 964.1, 1.4, 155, 5.7, null, 0.2]]]);
  assert.deepEqual(faltando, ['radiação']);
});

test('recusa outra estação, pelo código ou pela pressão', () => {
  assert.throws(() => lerINMET(ANUAL.replace('A735', 'A736')), /estação A736/);
  const litoral = Array.from(
    { length: 30 },
    (_, i) => `${String(1 + Math.floor(i / 24)).padStart(2, '0')}/12/2026;${String(i % 24).padStart(2, '0')}00;25,0;26,0;1012,0`,
  ).join('\n');
  assert.throws(() => lerINMET(`Data;Hora UTC;Temp. Ins. (C);Temp. Max. (C);Pressao Ins. (hPa)\n${litoral}`), /outra estação/);
  assert.throws(() => lerINMET('nada aqui'), /Não encontrei leituras/);
});

test('números e limites físicos', () => {
  assert.equal(lerNumero('"25,8"'), 25.8);
  assert.equal(lerNumero(',2'), 0.2);
  for (const vazio of ['', '////', 'null', '-9999', undefined]) assert.equal(lerNumero(vazio), null);
  const r = dentroDosLimites([99, 30, -20, 101, 10, 965, 3, 180, 5, 100, 200]);
  assert.deepEqual(r, [null, 30, null, null, 10, 965, 3, 180, 5, 100, null]);
});

test('aceita UTF-8 e Windows-1252', () => {
  assert.equal(decodificar(Buffer.from('ação', 'utf8')), 'ação');
  assert.equal(decodificar(Buffer.from('ação', 'latin1')), 'ação');
});
