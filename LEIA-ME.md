# Site A735: previsão contra observação

O site compara modelos do Open-Meteo com a estação A735 do INMET (José Bonifácio, SP). Um robô do GitHub Actions busca as previsões às 2h23, 8h23, 14h23 e 20h23 de Brasília e atualiza a página sozinho. O horário pode atrasar um pouco quando o GitHub está cheio.

## Colocar no ar

O repositório precisa ser público no plano gratuito do GitHub. O site e os dados ficam visíveis para qualquer pessoa com o link.

### Pelo terminal

No Fedora: `sudo dnf install git gh`. Depois, dentro desta pasta:

```bash
gh auth login -s workflow
git init -b main
git add .
git commit -m "Site A735"
gh repo create a735 --public --source=. --push
gh api -X POST 'repos/{owner}/{repo}/pages' -f build_type=workflow
gh workflow run robo.yml
```

Se o `git commit` pedir nome e e-mail, rode antes `git config --global user.name "Seu nome"` e `git config --global user.email "seu@email"`. O e-mail aparece no histórico público; o GitHub oferece um endereço privado em Settings, Emails.

Em alguns minutos o site abre em `https://SEU-USUARIO.github.io/a735/`.

### Pelo navegador

1. Crie um repositório público chamado `a735` em https://github.com/new, com a opção de adicionar um README marcada.
2. Em Settings, Pages, escolha **GitHub Actions** no campo Source.
3. Em Add file, Upload files, arraste `index.html`, `robo`, `inmet` e `.gitignore`. Salve.
4. Em Add file, Create new file, dê o nome `.github/workflows/robo.yml` e cole o conteúdo do arquivo de mesmo nome. Salve. Isso já dispara o robô.

## Usar no dia a dia

- **Histórico da estação:** nada a fazer. O robô lê os [arquivos anuais do INMET](https://portal.inmet.gov.br/dadoshistoricos) desde 2007 e confere todo dia se o do ano atual mudou. O INMET costuma acrescentar o mês fechado no começo do mês seguinte.
- **Mês atual:** o arquivo anual ainda não tem esses dias. Para vê-los antes, baixe o CSV na [tabela da A735](https://tempo.inmet.gov.br/TabelaEstacoes/A735) e envie para a pasta `inmet` (Add file, Upload files). O nome do arquivo não importa e os dias podem repetir.
- **Buracos da estação:** o robô baixa o ERA5 todo dia, ajusta à A735 e completa as horas sem medição, com uns 6 dias de atraso. Quando o INMET publica a medição, ela toma o lugar do ERA5. No site, a chave Completar com ERA5 desliga isso.
- **Previsões:** nada a fazer. Para forçar uma atualização, abra Actions, Atualizar site, Run workflow.
- **Previsão combinada:** a cada execução, o robô junta os modelos numa previsão de máxima e mínima para 7 dias e anota em `dados/emitidas.json` o que publicou, para o site medir o acerto real dela.
- **Rodada de cada modelo:** aparece na aba Previsão. Modelo com rodada de mais de 36 horas sai da combinada até se atualizar.
- **Dias antigos:** para cada dia desde janeiro de 2024, o robô busca as previsões da época, até 300 dias por execução. O Open-Meteo não guarda previsões mais antigas que isso.
- **WeatherNext 3:** o Open-Meteo guarda só a rodada mais recente. O robô salva as próximas, então a antecedência de 1 dia começa a ter dados no dia seguinte à primeira execução, e a de 7 dias, uma semana depois.

## Se algo falhar

- **O passo deploy-pages falhou:** falta ligar o Pages (Settings, Pages, Source: GitHub Actions). Depois rode o robô de novo.
- **O passo que guarda os dados falhou por permissão:** em Settings, Actions, General, Workflow permissions, escolha Read and write permissions.
- **Apareceu a faixa laranja no site:** faz mais de 12 horas que o robô não consegue coletar previsões. Abra Actions, veja o erro da última execução e tente Run workflow.
- **O robô parou:** o GitHub desliga tarefas agendadas de repositórios públicos após 60 dias sem atividade. Como o robô grava dados todo dia, isso não deve acontecer. Se acontecer, religue em Actions.

## O que tem aqui

- `index.html`: o site inteiro. Também funciona sozinho, aberto direto no navegador.
- `robo/robo.mjs`: coleta e montagem.
- `robo/historico.mjs`: leitura dos arquivos anuais do INMET.
- `robo/era5.mjs`: coleta do ERA5 e preenchimento dos buracos.
- `robo/combina.mjs`: previsão combinada.
- `inmet/`: seus CSVs.
- `dados/`: criada pelo robô, com um arquivo de medições por ano (`obs`), um do ERA5 original por ano (`era5`) e um de previsões por dia (`dias`).
