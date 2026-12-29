// O convite do navegador para instalar o site como aplicativo. Ele chega uma vez, logo que a página abre, e só serve uma vez.
let convite = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // sem faixa no pé da tela: o botão fica na janela Receber alertas
  convite = e;
});

export const podeInstalar = () => Boolean(convite);
export async function instalar() {
  const e = convite;
  convite = null;
  e.prompt();
  await e.userChoice;
}
