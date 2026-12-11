# Testes do construtor

Suíte fixa do **menu de seções**. Ela abre o `index.html` gerado no Chrome
headless (via DevTools Protocol), sem dependências npm.

## Pré-requisitos

- `index.html` gerado por `montar-single.ps1`.
- Chrome instalado no caminho padrão `C:\Program Files\Google\Chrome\Application\chrome.exe`.
  Para outro caminho, defina `CHROME_PATH`.

## Rodar

```powershell
node testes/menu-secoes.test.js
```

O script copia o `index.html` para `%TEMP%\opencode\apb-testes-menu-secoes`,
injeta cada fixture no `localStorage` e valida:

- projeto antigo (sem `menuSecoes.estilo`): normalização para `link`, gap 16,
  cores desligadas e ausência de `menu.estilo`;
- controles exclusivos do menu de seções (`menuSecoes*`), sem controles de
  aparência para o menu do site;
- canvas, exportação e prévia exata com as classes/variáveis aplicadas;
- expansão inicial das seções na exportação (`paginaSecoesExpandidas`): padrão
  recolhido e conteúdo aberto quando configurado;
- fundo personalizado da citação (ligar/desligar, cor e contraste automático);
- botão com link dentro de texto rico (classe `richtext-btn` preservada na
  citação, no canvas, na prévia e na exportação);
- botão inline: clique apenas seleciona o bloco (sem abrir modal), e a edição
  de texto/URL acontece pelo inspetor ou pela barra de formatação, sem perder a classe;
- aparência do botão inline (`#apbBtnModal`): fundo, cor do texto, formato e
  tamanho aplicados no canvas e na exportação, além de "Usar o padrão do tema"
  para limpar os estilos inline e restaurar o contraste automático;
- menu do site intacto (`apb-site-menu` sem classes ou `style` de aparência,
  `margin-left: 18px` preservado, header exportado sem variáveis);
- exportação sem `<script>` e com CSP `default-src 'none'`;
- selo de build do topo (`#apbBuild`) com o hash do documento e origem `local`.

## Fixtures

- `fixtures/projeto-antigo.json` — projeto salvo antes da funcionalidade.
- `fixtures/projeto-secoes.json` — projeto com aparência personalizada
  (botão, direita, gap 30, efeito sombra, cores próprias).

As fixtures são estáveis de propósito: mudanças de comportamento devem ser
acompanhadas de ajuste nas asserções, não de novos estados gerados na hora.
