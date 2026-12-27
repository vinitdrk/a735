// Leitor de BUFR, o formato binário da Organização Meteorológica Mundial (OMM) para leituras de estações.
// Conhece só a mensagem das estações automáticas do INMET: sequências 301150 (identificação) e 307091 (última hora).
// Cada descritor é um número FXXYYY: F = 0 é um valor, 1 é uma repetição e 3 é uma lista de outros descritores.

/** Tabela D da OMM: o que vale cada sequência. */
// prettier-ignore
const SEQUENCIAS = {
  301004: [1001, 1002, 1015, 2001],
  301011: [4001, 4002, 4003],
  301012: [4004, 4005],
  301021: [5001, 6001],
  301089: [1101, 1102],
  301090: [301004, 301011, 301012, 301021, 7030, 7031],
  301091: [2180, 2181, 2182, 2183, 2184, 2179, 2186, 2187, 2188, 2189],
  301150: [1125, 1126, 1127, 1128],
  302001: [10004, 10051, 10061, 10063],
  302021: [22001, 22011, 22021],
  302069: [7032, 7033, 33041, 20001],
  302071: [7032, 7033, 8021, 4025, 11001, 11002, 8021, 103002, 4025, 11043, 11041, 4025, 11016, 11017],
  302072: [7032, 7033, 12101, 12103, 13003],
  302073: [20010, 105004, 8002, 20011, 20012, 33041, 20013],
  302074: [20003, 4025, 20004, 20005],
  302076: [20021, 20022, 26020, 20023, 20024, 20025, 20026],
  302077: [7032, 7033, 4025, 12111, 12112, 7032, 4025, 12112],
  302078: [2176, 20062, 2177, 13013],
  302079: [7032, 2175, 2178, 4025, 13011],
  302080: [2185, 4025, 13033],
  302081: [4025, 14031],
  302082: [4025, 14002, 14004, 14016, 14028, 14029, 14030],
  302083: [4025, 8023, 10004, 11001, 11002, 12101, 13003, 8023],
  302175: [8021, 4025, 13155, 13058, 8021],
  307063: [7061, 12130],
  307091: [
    301089, 301090, 8010, 301091, 302001, 7004, 10009, 302072, 103000, 31000, 101005, 307063, 7061, 101000, 31000, 302069,
    7032, 7033, 105000, 31000, 20031, 20032, 2038, 22043, 302021, 101000, 31000, 302078, 101000, 31000, 302073,
    101000, 31000, 302074, 101000, 31000, 302175, 102000, 31000, 4025, 302076, 302071, 302077, 7033, 101000, 31000, 302079,
    7032, 101000, 31000, 302080, 101000, 31000, 302081, 101000, 31000, 302082, 102000, 31000, 4025, 13059,
    101000, 31000, 302083, 33005, 33006,
  ],
};

/** Tabela B da OMM: quantos bits ocupa cada valor. */
// prettier-ignore
const BITS = {
  1001: 7, 1002: 10, 1015: 160, 1101: 10, 1102: 30, 1125: 4, 1126: 16, 1127: 16, 1128: 128, 2001: 2, 2038: 4,
  2175: 4, 2176: 4, 2177: 4, 2178: 4, 2179: 4, 2180: 4, 2181: 21, 2182: 4, 2183: 4, 2184: 4, 2185: 4, 2186: 30,
  2187: 18, 2188: 21, 2189: 12, 4001: 12, 4002: 4, 4003: 6, 4004: 5, 4005: 6, 4025: 12, 5001: 25, 6001: 26, 7004: 14,
  7030: 17, 7031: 17, 7032: 16, 7033: 12, 7061: 14, 8002: 6, 8010: 5, 8021: 5, 8023: 6, 10004: 14, 10009: 17,
  10051: 14, 10061: 10, 10063: 4, 11001: 9, 11002: 12, 11016: 9, 11017: 9, 11041: 12, 11043: 9, 12101: 16, 12103: 16,
  12111: 16, 12112: 16, 12130: 16, 13003: 7, 13011: 14, 13013: 16, 13033: 10, 13058: 7, 13059: 7, 13155: 16,
  14002: 17, 14004: 17, 14016: 15, 14028: 20, 14029: 20, 14030: 20, 14031: 11, 20001: 13, 20003: 9, 20004: 5,
  20005: 5, 20010: 7, 20011: 4, 20012: 6, 20013: 11, 20021: 30, 20022: 4, 20023: 18, 20024: 3, 20025: 21, 20026: 4,
  20031: 7, 20032: 3, 20062: 5, 22001: 9, 22011: 6, 22021: 10, 22043: 15, 26020: 11, 31000: 1, 33005: 30, 33006: 3,
  33041: 2,
};

/** Os que viram medida, com a escala e a referência: valor = (inteiro + referência) / escala. O resto fica como veio. */
// prettier-ignore
const ESCALAS = {
  4025: [1, -2048], 10004: [0.1, 0], 11002: [10, 0], 11041: [10, 0], 13011: [10, -1],
  12101: [100, 0], 12103: [100, 0], 12111: [100, 0], 12112: [100, 0],
};

const VALOR = 0;
const REPETICAO = 1;
const SEQUENCIA = 3;

/** Percorre os descritores na ordem da mensagem e devolve pares [descritor, valor], com null no que não foi medido. */
function* percorrer(fila, bits) {
  for (let i = 0; i < fila.length; i++) {
    const descritor = fila[i];
    const tipo = Math.floor(descritor / 1e5);
    if (tipo === VALOR) {
      const n = BITS[descritor];
      if (!n) throw Error(`BUFR com o elemento desconhecido ${descritor}`);
      const inteiro = bits(n);
      const [escala, referencia] = ESCALAS[descritor] || [1, 0];
      yield [descritor, inteiro === null ? null : (inteiro + referencia) / escala];
    } else if (tipo === SEQUENCIA) {
      if (!SEQUENCIAS[descritor]) throw Error(`BUFR com a sequência desconhecida ${descritor}`);
      yield* percorrer(SEQUENCIAS[descritor], bits);
    } else if (tipo === REPETICAO) {
      const quantos = Math.floor(descritor / 1000) % 100;
      // 1XX000 traz na própria mensagem quantas vezes repetir
      const vezes = descritor % 1000 || bits(BITS[fila[++i]], true);
      const grupo = fila.slice(i + 1, i + 1 + quantos);
      for (let k = 0; k < vezes; k++) yield* percorrer(grupo, bits);
      i += quantos;
    } else throw Error(`BUFR com o operador desconhecido ${descritor}`);
  }
}

/** Lê os bits em ordem. Tudo 1 quer dizer "sem valor", a não ser numa contagem. Textos são pulados. */
function leitorDeBits(bytes, inicio, fim) {
  let p = inicio * 8;
  return (n, contagem = false) => {
    if (p + n > fim * 8) throw Error('BUFR cortado no meio');
    if (n > 32) {
      p += n;
      return null;
    }
    let x = 0;
    for (let k = 0; k < n; k++, p++) x = x * 2 + ((bytes[p >> 3] >> (7 - (p & 7))) & 1);
    return !contagem && n > 1 && x === 2 ** n - 1 ? null : x;
  };
}

/**
 * @param {Uint8Array} bytes uma mensagem BUFR, edição 4
 * @returns {[number, number|null][]} pares [descritor, valor]
 */
export function lerBufr(bytes) {
  const inteiro = (i, n) => bytes.subarray(i, i + n).reduce((x, b) => x * 256 + b, 0);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'BUFR' || bytes[7] !== 4) throw Error('não é uma mensagem BUFR 4');
  const secao1 = 8;
  const secao2 = secao1 + inteiro(secao1, 3);
  const temSecao2 = bytes[secao1 + 9] & 0x80;
  const secao3 = temSecao2 ? secao2 + inteiro(secao2, 3) : secao2;
  const secao4 = secao3 + inteiro(secao3, 3);
  const comprimida = bytes[secao3 + 6] & 0x40;
  if (inteiro(secao3 + 4, 2) !== 1 || comprimida) throw Error('BUFR com mais de uma leitura');
  const descritores = [];
  for (let i = secao3 + 7; i + 1 < secao4; i += 2) descritores.push((bytes[i] >> 6) * 1e5 + (bytes[i] & 63) * 1e3 + bytes[i + 1]);
  const fim = Math.min(bytes.length, secao4 + inteiro(secao4, 3));
  return [...percorrer(descritores, leitorDeBits(bytes, secao4 + 4, fim))];
}
