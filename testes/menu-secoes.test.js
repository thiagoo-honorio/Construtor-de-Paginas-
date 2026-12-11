// Suíte fixa do menu de seções.
// Valida: normalização de projeto antigo, controles exclusivos do menu de seções,
// canvas, prévia exata, exportação e isolamento total do menu do site.
//
// Uso: node testes/menu-secoes.test.js
// Requisitos: index.html gerado por montar-single.ps1 e Chrome instalado
// (ou defina CHROME_PATH).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { runScenario } = require('./cdp-runner.js');

const RAIZ = path.resolve(__dirname, '..');
const BUILD = path.join(RAIZ, 'index.html');
const AREA = path.join(os.tmpdir(), 'opencode', 'apb-testes-menu-secoes');
const CHAVE = 'utfpr_page_builder_v1';

function lerFixture(nome) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', nome), 'utf8'));
}

function prepararArea() {
  if (!fs.existsSync(BUILD)) {
    throw new Error('index.html não encontrado. Rode montar-single.ps1 antes dos testes.');
  }
  fs.rmSync(AREA, { recursive: true, force: true });
  fs.mkdirSync(AREA, { recursive: true });
  fs.copyFileSync(BUILD, path.join(AREA, 'index.html'));
  return pathToFileURL(path.join(AREA, 'index.html')).href;
}

function preludeComEstado(estado) {
  const json = JSON.stringify(JSON.stringify(estado));
  return `try{localStorage.setItem('${CHAVE}', ${json}); localStorage.removeItem('${CHAVE}_backup');}catch(e){}`;
}

function checks(nome, condicoes) {
  let falhas = 0;
  for (const [rotulo, ok] of condicoes) {
    if (!ok) { falhas++; console.log('FALHA', nome, '-', rotulo); }
    else { console.log('OK   ', nome, '-', rotulo); }
  }
  return falhas;
}

function conferirSelo(out) {
  return [
    ['selo de build existe', typeof out.seloTexto === 'string' && out.seloTexto.indexOf('build ') === 0],
    ['selo usa o hash do documento', out.hash !== 'dev' && out.seloTexto === 'build ' + out.hash],
    ['selo indica origem local (file://)', out.seloOrigem === 'local'],
    ['selo expõe o hash em data-build', out.seloBuild === out.hash]
  ];
}

const ACAO_ABRIR = `
  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function q(nome){ return document.querySelector('[data-apb-prop="' + nome + '"]'); }
  function seloSaida(){
    var selo = document.getElementById('apbBuild');
    return {
      seloTexto: selo ? selo.textContent : null,
      seloOrigem: selo ? selo.getAttribute('data-origem') : null,
      seloBuild: selo ? selo.getAttribute('data-build') : null,
      hash: document.documentElement.getAttribute('data-build')
    };
  }
`;

async function cenarioAntigo(url) {
  const estado = lerFixture('projeto-antigo.json');
  const r = await runScenario({
    url,
    profile: path.join(AREA, 'profile-antigo'),
    prelude: preludeComEstado(estado),
    waitFor: 'window.APB && window.APB.abrir',
    waitMs: 12000,
    settleMs: 900,
    action: `return (async function(){
      ${ACAO_ABRIR}
      var out = seloSaida();
      document.getElementById('apbAbrirBtn').click();
      await sleep(350);
      var est = window.APB.estado();
      var pg = est.paginas[0];
      out.estilo = pg.menuSecoes && pg.menuSecoes.estilo;
      out.secoesExpandidasPadrao = pg.secoesExpandidas;
      out.temMenuEstiloSite = !!(est.menu && est.menu.estilo);
      document.querySelector('[data-apb-pagina]').click();
      await sleep(250);
      out.controles = {
        secForma: !!q('menuSecoesForma'),
        secGap: !!q('menuSecoesGap'),
        secAlinhamento: !!q('menuSecoesAlinhamento'),
        secCores: !!q('menuSecoesCoresAtivo'),
        siteForma: !!q('menuForma'),
        siteCores: !!q('menuCoresAtivo')
      };
      var nav = document.querySelector('.apb-section-menu');
      out.canvasClasse = nav ? nav.className : null;
      out.canvasStyle = nav ? nav.getAttribute('style') : null;
      var site = document.querySelector('.apb-site-menu');
      var siteLink = site ? site.querySelector('.apb-menu-link:not(.apb-menu-link--atual)') : null;
      out.siteClasse = site ? site.className : null;
      out.siteStyle = site ? site.getAttribute('style') : null;
      out.siteMargem = siteLink ? getComputedStyle(siteLink).marginLeft : null;
      var html = window.APB.exportarHTML(0);
      out.exportClassePadrao = html.indexOf('class="section-menu menu-estilo-link menu-alinhar-left') >= 0;
      out.exportGap16 = html.indexOf('--menu-gap:16px') >= 0;
      out.exportRecolhidas = (html.match(/<details class="sec-dobra">/g) || []).length === pg.secoes.length &&
        !/<details class="sec-dobra" open>/.test(html);
      out.exportSiteLimpo = html.indexOf('<header class="site-menu">') >= 0 && !/class="site-menu menu-/.test(html);
      out.exportSemScript = !/<script/i.test(html);
      out.exportCsp = html.indexOf("default-src 'none'") >= 0;
      return out;
    })();`
  });

  console.log('\n== Projeto antigo (sem menuSecoes.estilo) ==');
  console.log('cond:', r.cond, '| erros:', r.erros);
  const o = r.result || {};
  let falhas = 0;
  falhas += checks('estado', [
    ['projeto carregou', r.cond === true && !o.erro],
    ['menuSecoes ganhou estilo padrão', !!o.estilo],
    ['seções começam recolhidas por padrão', o.secoesExpandidasPadrao === false],
    ['forma padrão link', o.estilo && o.estilo.forma === 'link'],
    ['alinhamento padrão left', o.estilo && o.estilo.alinhamento === 'left'],
    ['gap padrão 16', o.estilo && o.estilo.gap === 16],
    ['cores desligadas', o.estilo && o.estilo.coresAtivo === false],
    ['menu do site não ganhou estilo', o.temMenuEstiloSite === false]
  ]);
  falhas += checks('controles', [
    ['existe forma do menu de seções', o.controles && o.controles.secForma === true],
    ['existe gap do menu de seções', o.controles && o.controles.secGap === true],
    ['existe alinhamento do menu de seções', o.controles && o.controles.secAlinhamento === true],
    ['existe cores do menu de seções', o.controles && o.controles.secCores === true],
    ['não existe forma do menu do site', o.controles && o.controles.siteForma === false],
    ['não existe cores do menu do site', o.controles && o.controles.siteCores === false]
  ]);
  falhas += checks('canvas/exportação', [
    ['canvas usa classes padrão do menu de seções', (o.canvasClasse || '').indexOf('apb-menu-estilo-link apb-menu-alinhar-left') >= 0],
    ['canvas emite as variáveis padrão', (o.canvasStyle || '').replace(/\s/g, '').indexOf('--menu-gap:16px') >= 0],
    ['exportação usa classes padrão', o.exportClassePadrao === true],
    ['exportação usa gap 16', o.exportGap16 === true],
    ['exportação começa com seções recolhidas', o.exportRecolhidas === true],
    ['exportação mantém o header do site limpo', o.exportSiteLimpo === true],
    ['exportação sem script', o.exportSemScript === true],
    ['exportação com CSP', o.exportCsp === true],
    ['menu do site sem classes de estilo', o.siteClasse === 'apb-site-menu'],
    ['menu do site sem style inline', o.siteStyle === null || o.siteStyle === ''],
    ['menu do site mantém margin-left 18px', o.siteMargem === '18px']
  ]);
  falhas += checks('selo de build', conferirSelo(o));
  return falhas;
}

async function cenarioPersonalizado(url) {
  const estado = lerFixture('projeto-secoes.json');
  const r = await runScenario({
    url,
    profile: path.join(AREA, 'profile-secoes'),
    prelude: preludeComEstado(estado),
    waitFor: 'window.APB && window.APB.abrir',
    waitMs: 12000,
    settleMs: 900,
    action: `return (async function(){
      ${ACAO_ABRIR}
      var out = seloSaida();
      document.getElementById('apbAbrirBtn').click();
      await sleep(350);
      var est = window.APB.estado();
      out.estilo = est.paginas[0].menuSecoes.estilo;
      out.temMenuEstiloSite = !!(est.menu && est.menu.estilo);
      document.querySelector('[data-apb-pagina]').click();
      await sleep(250);
      var exp = q('paginaSecoesExpandidas');
      out.temControleExpandidas = !!exp;
      if (exp) {
        exp.value = 'sim';
        exp.dispatchEvent(new Event('input', { bubbles: true }));
        exp.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(250);
      out.estadoExpandidas = window.APB.estado().paginas[0].secoesExpandidas;
      var gap = q('menuSecoesGap');
      out.temControleGap = !!gap;
      if (gap) {
        gap.value = '0';
        gap.dispatchEvent(new Event('input', { bubbles: true }));
        gap.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(250);
      out.estadoGapZero = window.APB.estado().paginas[0].menuSecoes.estilo.gap;
      var listaZero = document.querySelector('.apb-section-menu-list');
      out.canvasGapZero = listaZero ? getComputedStyle(listaZero).columnGap : null;
      if (gap) {
        gap.value = '24';
        gap.dispatchEvent(new Event('input', { bubbles: true }));
        gap.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await sleep(300);
      out.estadoGap = window.APB.estado().paginas[0].menuSecoes.estilo.gap;

      var cit = document.querySelector('[data-apb-block="b3"]');
      out.citacaoExiste = !!cit;
      var citBq = cit ? cit.querySelector('blockquote') : null;
      out.citacaoFundoInicial = citBq ? getComputedStyle(citBq).backgroundColor : null;
      var citBtn = cit ? cit.querySelector('a.richtext-btn') : null;
      out.citacaoBotaoExiste = !!citBtn;
      out.citacaoBotaoFundo = citBtn ? getComputedStyle(citBtn).backgroundColor : null;
      out.citacaoBotaoTexto = citBtn ? getComputedStyle(citBtn).color : null;
      out.citacaoBotaoDecor = citBtn ? getComputedStyle(citBtn).textDecorationLine : null;
      if (cit) {
        citBq.click();
        await sleep(300);
        out.temBotaoFmt = !!document.querySelector('#apbFmtbar [data-cmd="createBotao"]');
        out.temControleCitacaoFundo = !!q('blocoCitacaoFundoAtivo');
        var chk = q('blocoCitacaoFundoAtivo');
        if (chk && chk.checked) chk.click();
        await sleep(300);
        var desligada = window.APB.estado().paginas[0].secoes[0].blocos.filter(function (x) { return x.id === 'b3'; })[0];
        out.citacaoDesligada = desligada ? { fundoAtivo: desligada.fundoAtivo, fundo: desligada.fundo } : null;
        var chk2 = q('blocoCitacaoFundoAtivo');
        if (chk2 && !chk2.checked) chk2.click();
        await sleep(300);
        var corFundo = q('blocoCitacaoFundo');
        out.temControleCitacaoCor = !!corFundo;
        if (corFundo) {
          corFundo.value = '#334455';
          corFundo.dispatchEvent(new Event('input', { bubbles: true }));
          corFundo.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await sleep(300);
        var cit2 = document.querySelector('[data-apb-block="b3"]');
        var bq2 = cit2 ? cit2.querySelector('blockquote') : null;
        out.citacaoFundoFinal = bq2 ? getComputedStyle(bq2).backgroundColor : null;
        out.citacaoCorTexto = bq2 ? getComputedStyle(bq2).color : null;
        var finalCit = window.APB.estado().paginas[0].secoes[0].blocos.filter(function (x) { return x.id === 'b3'; })[0];
        out.citacaoEstado = finalCit ? { fundoAtivo: finalCit.fundoAtivo, fundo: finalCit.fundo } : null;
      }
      var b1Rich = document.querySelector('[data-apb-block="b1"] .apb-rich');
      if (b1Rich) {
        b1Rich.focus();
        var rng = document.createRange();
        rng.selectNodeContents(b1Rich);
        rng.collapse(false);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(rng);
        var cmdBtn = document.querySelector('#apbFmtbar [data-cmd="createBotao"]');
        if (cmdBtn) cmdBtn.click();
        await sleep(300);
        out.modalBotaoAberto = document.getElementById('apbModal').classList.contains('apb-aberto');
        var in1 = document.getElementById('apbModalInput');
        var in2 = document.getElementById('apbModalInput2');
        if (in1) in1.value = 'Abrir edital';
        if (in2) in2.value = 'https://example.com/edital';
        var ok = document.getElementById('apbModalOk');
        if (ok) ok.click();
        await sleep(400);
        var b1Final = window.APB.estado().paginas[0].secoes[0].blocos.filter(function (x) { return x.id === 'b1'; })[0];
        out.botaoInserido = !!(b1Final && b1Final.html.indexOf('class="richtext-btn"') >= 0);
        out.botaoInseridoHref = !!(b1Final && b1Final.html.indexOf('https://example.com/edital') >= 0);
        out.botaoInseridoTexto = !!(b1Final && b1Final.html.indexOf('Abrir edital') >= 0);
      }
      var nav = document.querySelector('.apb-section-menu');
      out.canvasClasse = nav ? nav.className : null;
      out.canvasStyle = nav ? nav.getAttribute('style') : null;
      var lista = nav ? nav.querySelector('.apb-section-menu-list') : null;
      out.canvasGap = lista ? getComputedStyle(lista).columnGap : null;
      out.canvasJustify = lista ? getComputedStyle(lista).justifyContent : null;
      var link = nav ? nav.querySelector('.apb-section-link') : null;
      out.canvasFundo = link ? getComputedStyle(link).backgroundColor : null;
      out.canvasRaio = link ? getComputedStyle(link).borderTopLeftRadius : null;
      var site = document.querySelector('.apb-site-menu');
      var siteLink = site ? site.querySelector('.apb-menu-link:not(.apb-menu-link--atual)') : null;
      out.siteClasse = site ? site.className : null;
      out.siteStyle = site ? site.getAttribute('style') : null;
      out.siteMargem = siteLink ? getComputedStyle(siteLink).marginLeft : null;
      var html = window.APB.exportarHTML(0);
      var compacto = html.replace(/\\s/g, '');
      out.exportClasse = html.indexOf('class="section-menu menu-estilo-botao menu-alinhar-right menu-efeito-sombra') >= 0;
      out.exportVars = compacto.indexOf('--menu-gap:24px') >= 0 &&
        compacto.indexOf('--menu-raio:12px') >= 0 &&
        compacto.indexOf('--menu-borda-largura:3px') >= 0 &&
        compacto.indexOf('--menu-fundo:#334455') >= 0 &&
        compacto.indexOf('--menu-hover-fundo:#223344') >= 0;
      out.exportCitacao = compacto.indexOf('background:#334455') >= 0 && compacto.indexOf('color:#f8fafc') >= 0;
      out.exportBotaoClasse = html.indexOf('class="richtext-btn"') >= 0;
      out.exportBotaoCss = compacto.indexOf('.richtext-btn{display:inline-block') >= 0;
      out.exportBotaoRico = out.exportBotaoClasse && out.exportBotaoCss;
      out.exportExpandidas = (html.match(/<details class="sec-dobra" open>/g) || []).length === 2;
      out.exportSiteLimpo = html.indexOf('<header class="site-menu">') >= 0 && !/class="site-menu menu-/.test(html);
      out.exportSiteSemVars = !/class="site-menu"[^>]*--menu-gap/.test(html);
      out.exportSemScript = !/<script/i.test(html);
      out.exportCsp = html.indexOf("default-src 'none'") >= 0;

      document.getElementById('apbPreview').click();
      await sleep(700);
      var iframe = document.getElementById('apbPreviewFrame');
      var doc = iframe && iframe.contentDocument;
      out.previewExiste = !!doc;
      out.previewClasse = !!(doc && doc.querySelector('.section-menu.menu-estilo-botao.menu-alinhar-right.menu-efeito-sombra'));
      out.previewSiteLimpo = !!(doc && doc.querySelector('header.site-menu:not(.menu-estilo-botao):not(.menu-estilo-pilula):not(.menu-estilo-link)'));
      out.previewSiteStyle = doc && doc.querySelector('.site-menu') ? doc.querySelector('.site-menu').getAttribute('style') : null;
      var previewCit = doc ? doc.querySelector('.blk--citacao') : null;
      out.previewCitacaoFundo = previewCit ? getComputedStyle(previewCit).backgroundColor : null;
      out.previewCitacaoTexto = previewCit ? getComputedStyle(previewCit).color : null;
      var previewBtn = doc ? doc.querySelector('.blk--citacao a.richtext-btn') : null;
      out.previewBotaoExiste = !!previewBtn;
      out.previewBotaoFundo = previewBtn ? getComputedStyle(previewBtn).backgroundColor : null;
      out.previewBotaoTexto = previewBtn ? getComputedStyle(previewBtn).color : null;
      out.previewExpandidas = !!(doc && doc.querySelectorAll('.sec-dobra[open]').length === 2);
      return out;
    })();`
  });

  console.log('\n== Projeto com aparência personalizada ==');
  console.log('cond:', r.cond, '| erros:', r.erros);
  const o = r.result || {};
  let falhas = 0;
  falhas += checks('estado', [
    ['projeto carregou', r.cond === true && !o.erro],
    ['forma botao preservada', o.estilo && o.estilo.forma === 'botao'],
    ['alinhamento right preservado', o.estilo && o.estilo.alinhamento === 'right'],
    ['efeito sombra preservado', o.estilo && o.estilo.efeito === 'sombra'],
    ['raio 12 preservado', o.estilo && o.estilo.raio === 12],
    ['cores ativas preservadas', o.estilo && o.estilo.coresAtivo === true],
    ['fundo preservado', o.estilo && o.estilo.fundo === '#334455'],
    ['menu do site não ganhou estilo', o.temMenuEstiloSite === false]
  ]);
  falhas += checks('controle', [
    ['existe controle de expansão das seções', o.temControleExpandidas === true],
    ['escolha "expandidas" grava no estado', o.estadoExpandidas === true],
    ['existe controle de gap', o.temControleGap === true],
    ['gap aceita 0 no estado', o.estadoGapZero === 0],
    ['gap 0 aplicado no canvas', o.canvasGapZero === '0px'],
    ['gap alterado para 24 no estado', o.estadoGap === 24]
  ]);
  falhas += checks('citação', [
    ['bloco de citação existe', o.citacaoExiste === true],
    ['fundo inicial da fixture aplicado', o.citacaoFundoInicial === 'rgb(255, 221, 136)'],
    ['botão dentro da citação existe', o.citacaoBotaoExiste === true],
    ['botão usa a cor principal no canvas', o.citacaoBotaoFundo === 'rgb(37, 99, 235)'],
    ['botão usa texto branco no canvas', o.citacaoBotaoTexto === 'rgb(255, 255, 255)'],
    ['botão não aparece sublinhado', o.citacaoBotaoDecor === 'none'],
    ['barra de formatação oferece inserir botão', o.temBotaoFmt === true],
    ['modal de inserir botão abre', o.modalBotaoAberto === true],
    ['inserção grava a classe richtext-btn', o.botaoInserido === true],
    ['inserção grava o endereço', o.botaoInseridoHref === true],
    ['inserção grava o texto do botão', o.botaoInseridoTexto === true],
    ['existe controle de fundo da citação', o.temControleCitacaoFundo === true],
    ['desligar limpa fundo ativo e cor', o.citacaoDesligada && o.citacaoDesligada.fundoAtivo === false && o.citacaoDesligada.fundo === ''],
    ['religar mostra o seletor de cor', o.temControleCitacaoCor === true],
    ['cor escolhida aplicada no canvas', o.citacaoFundoFinal === 'rgb(51, 68, 85)'],
    ['texto fica claro em fundo escuro', o.citacaoCorTexto === 'rgb(248, 250, 252)'],
    ['estado guarda fundo ativo e cor', o.citacaoEstado && o.citacaoEstado.fundoAtivo === true && o.citacaoEstado.fundo === '#334455']
  ]);
  falhas += checks('canvas', [
    ['classes botao/direita/sombra', (o.canvasClasse || '').indexOf('apb-menu-estilo-botao') >= 0 && (o.canvasClasse || '').indexOf('apb-menu-alinhar-right') >= 0 && (o.canvasClasse || '').indexOf('apb-menu-efeito-sombra') >= 0],
    ['style com gap/cor', (o.canvasStyle || '').replace(/\s/g, '').indexOf('--menu-gap:24px') >= 0 && (o.canvasStyle || '').replace(/\s/g, '').indexOf('--menu-fundo:#334455') >= 0],
    ['gap computado 24px', o.canvasGap === '24px'],
    ['alinhamento à direita', ['flex-end', 'end', 'flow-end'].includes(o.canvasJustify)],
    ['fundo aplicado', o.canvasFundo === 'rgb(51, 68, 85)'],
    ['raio do botão 12px', o.canvasRaio === '12px'],
    ['menu do site sem classes de estilo', o.siteClasse === 'apb-site-menu'],
    ['menu do site sem style inline', o.siteStyle === null || o.siteStyle === ''],
    ['menu do site mantém margin-left 18px', o.siteMargem === '18px']
  ]);
  falhas += checks('exportação/prévia', [
    ['exportação com classes personalizadas', o.exportClasse === true],
    ['exportação com variáveis personalizadas', o.exportVars === true],
    ['exportação com fundo da citação', o.exportCitacao === true],
    ['exportação preserva botão dentro do texto rico', o.exportBotaoRico === true],
    ['exportação começam expandidas quando configurado', o.exportExpandidas === true],
    ['exportação mantém header do site limpo', o.exportSiteLimpo === true],
    ['exportação não põe variáveis no site', o.exportSiteSemVars === true],
    ['exportação sem script', o.exportSemScript === true],
    ['exportação com CSP', o.exportCsp === true],
    ['prévia existe', o.previewExiste === true],
    ['prévia com classes personalizadas', o.previewClasse === true],
    ['prévia com site limpo', o.previewSiteLimpo === true],
    ['prévia sem style no site', o.previewSiteStyle === null || o.previewSiteStyle === ''],
    ['prévia com fundo da citação', o.previewCitacaoFundo === 'rgb(51, 68, 85)'],
    ['prévia com texto claro na citação', o.previewCitacaoTexto === 'rgb(248, 250, 252)'],
    ['prévia preserva botão dentro da citação', o.previewBotaoExiste === true],
    ['prévia aplica a cor principal no botão', o.previewBotaoFundo === 'rgb(37, 99, 235)'],
    ['prévia aplica texto branco no botão', o.previewBotaoTexto === 'rgb(255, 255, 255)'],
    ['prévia começa com seções expandidas', o.previewExpandidas === true]
  ]);
  falhas += checks('selo de build', conferirSelo(o));
  return falhas;
}

async function main() {
  const url = prepararArea();
  let falhas = 0;
  falhas += await cenarioAntigo(url);
  falhas += await cenarioPersonalizado(url);
  console.log(falhas ? ('\nFALHAS: ' + falhas) : '\nTUDO OK');
  if (falhas) process.exitCode = 1;
}

main().catch(function (erro) {
  console.error(erro);
  process.exitCode = 1;
});
