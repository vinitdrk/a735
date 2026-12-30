// Antes de a página aparecer: o tema que a pessoa escolheu na chave. Sem escolha, vale o do aparelho.
try {
  const tema = localStorage.getItem('a735.tema');
  if (tema === 'light' || tema === 'dark') document.documentElement.style.colorScheme = tema;
} catch {
  // sem armazenamento, vale o do aparelho
}
