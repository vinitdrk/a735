// Mensagens BUFR de verdade, como o INMET as transmitiu, para testar o leitor.

/** A735 em 27/12/2026, 16h UTC. Na tabela do INMET: 34,9; 35,2; 33,5; 49; 22,5; 965,3; 1,8; 278; 4,1; sem radiação e sem chuva. */
export const DA_A735 = Buffer.from(
  'QlVGUgABDwQAABYAACsAAAAAAAb/IQAH6gwbEAAAAAALAAABgMGWx1sAAOIAAATAAAMzUyNTcwNjAwMDAwMDI0OUuAABwjraOlJ6mikCEnpySj' +
    'IKGkp4AAAAAAAC/VjcADST2hjPjIH5QP0Y////////////////////+W1ndv/f////+AS3/7wqub6x///////////////////////////7////' +
    'z//////////////////////fE/8A+j/8T+0WAS+/t///3xP+BS/t//+AS3/74jw5u+T//74n////////3xP/////vif/f2////////////////' +
    '//////v/5P///////////////8Nzc3Nw==',
  'base64',
);

/** Outra estação, com 5,3 mm de chuva na hora. */
export const DE_OUTRA = Buffer.from(
  'QlVGUgABDwQAABYAACsAAAAAAAb/IQAH6gwaEQAAAAALAAABgMGWx1sAAOIAAATAAANDMxMzcwNjAwMDAwMDI5MUuAACA4rdyoIKYmoqSpIJAi' +
    'IKmQJqSpqaeiqa/VjUQC9c8hgppEJ50T1g////////////////////+TIngf//////+AS3/7mCuTfb///////////////////////////7////' +
    'z//////////////////////fE/8A+j/8T+y8A1+/t///3xP+GC/t//+AS3/74ju3uXP//74n///////H3xADb///vif/fE//fE/////+AAf///' +
    '//////r+xP///////////////8Nzc3Nw==',
  'base64',
);

/** A mesma mensagem com outra data e hora: os quatro campos ficam juntos, depois de 383 bits de identificação. */
export function comData(mensagem, hora) {
  const t = new Date(hora * 36e5);
  const copia = Buffer.from(mensagem);
  let p = mensagem.indexOf(Buffer.from([0, 0, 226])) * 8 + 32 + 383;
  for (const [valor, bits] of [
    [t.getUTCFullYear(), 12],
    [t.getUTCMonth() + 1, 4],
    [t.getUTCDate(), 6],
    [t.getUTCHours(), 5],
  ])
    for (let k = bits - 1; k >= 0; k--, p++) {
      const mascara = 0x80 >> (p & 7);
      if ((valor >> k) & 1) copia[p >> 3] |= mascara;
      else copia[p >> 3] &= ~mascara;
    }
  return copia;
}
