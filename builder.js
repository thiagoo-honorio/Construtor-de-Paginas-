/* ==========================================================================
   CONSTRUTOR DE PÁGINAS (APB)
   Editor visual isolado, com estado versionado, sanitização e exportação.
   ========================================================================== */
(function () {
    'use strict';

    const VERSAO = 1;
    const LS_KEY = 'utfpr_page_builder_v1';
    const LS_BACKUP = 'utfpr_page_builder_v1_backup';
    const MAX_HISTORICO = 60;
    const LIMITES = { paginas: 50, secoes: 60, blocos: 200, itensEtapas: 12, itensAtores: 12, html: 60000, texto: 6000, imagem: 4 * 1024 * 1024 };

    const FONTES = {
        'Open Sans': { stack: "'Open Sans', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif", google: 'Open+Sans:wght@400;600;700;800' },
        'Inter': { stack: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif", google: 'Inter:wght@400;600;700;800' },
        'Lora': { stack: "'Lora', Georgia, 'Times New Roman', serif", google: 'Lora:wght@400;600;700' },
        'Georgia': { stack: "Georgia, 'Times New Roman', serif" },
        'Arial': { stack: 'Arial, Helvetica, sans-serif' }
    };

    const PRESETS = {
        conteudo: { nome: 'Conteúdo', dica: 'Seção branca com título e blocos.' },
        destaque: { nome: 'Destaque', dica: 'Faixa com fundo suave da cor principal.' },
        hero: { nome: 'Hero', dica: 'Abertura com gradiente, centralizada.' }
    };

    const TIPOS_BLOCO = {
        texto: 'Texto',
        titulo: 'Título',
        imagem: 'Imagem',
        video: 'Vídeo',
        etapas: 'Etapas',
        atores: 'Atores e jornada',
        link: 'Link / botão',
        lista: 'Lista',
        citacao: 'Citação',
        divisor: 'Divisor',
        espacador: 'Espaçamento'
    };

    const CORES_RAPIDAS = ['#2563eb', '#0f766e', '#7c3aed', '#b91c1c', '#c2410c', '#0f172a'];
    const TAGS_PERMITIDAS = new Set(['p', 'div', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'a', 'code', 'pre', 'span', 'hr']);
    const TIPOS_FUNDO_SECAO = ['cor', 'degrade', 'imagem'];
    const ALINHAMENTOS_SECAO = ['left', 'center', 'right'];
    const PRESETS_FUNDO_AVANCADO = ['hero', 'destaque'];

    let estado = null;
    let selecao = { tipo: 'pagina', id: null };
    let aberto = false;
    let previa = false;
    let previaPaginaId = null;
    let previaLargura = 'configurada';
    let previaExpandida = false;
    let previaUltimoHtml = '';
    let previaHashPendente = '';
    const documentosPontePrevia = new WeakSet();
    let sujo = false;
    let ultimoSalvoEm = null;
    let timerAuto = null;
    let antesEdicao = null;
    let antesInsp = null;
    let historico = [];
    let refazerPilha = [];
    let imagemAlvoId = null;
    let imagemAlvoLado = false;
    let imagemAlvoAtor = null;
    let imagemAlvoAtorSlot = 1;
    let imagemFundoSecaoId = null;
    let imagemUrlSemSrcNoFoco = false;
    let imagemLadoUrlSemSrcNoFoco = false;
    let modalResolver = null;
    let aparenciaCampo = null;
    let aparenciaAncora = null;
    let refs = {};
    let sequencia = 0;

    function uid(prefixo) {
        sequencia += 1;
        let aleatorio;
        try {
            aleatorio = (window.crypto && typeof window.crypto.randomUUID === 'function')
                ? window.crypto.randomUUID().slice(0, 8)
                : Math.random().toString(36).slice(2, 10);
        } catch (erro) {
            aleatorio = Math.random().toString(36).slice(2, 10);
        }
        return prefixo + '_' + Date.now().toString(36) + '_' + aleatorio + sequencia.toString(36);
    }

    function agora() { return new Date().toISOString(); }
    function clonar(obj) { return JSON.parse(JSON.stringify(obj)); }

    function esc(valor) {
        return String(valor == null ? '' : valor).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function texto(valor, limite) {
        const max = limite || LIMITES.texto;
        return String(valor == null ? '' : valor)
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
            .slice(0, max);
    }

    function slugify(valor) {
        return String(valor == null ? '' : valor)
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .replace(/-{2,}/g, '-')
            .slice(0, 60) || 'pagina';
    }

    function cor(valor, padrao) {
        let v = String(valor == null ? '' : valor).trim();
        if (/^#[0-9a-f]{3}$/i.test(v)) {
            v = '#' + v.slice(1).split('').map(function (c) { return c + c; }).join('');
        }
        return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : padrao;
    }

    function corRgba(hex, alfa) {
        const h = cor(hex, '#2563eb').slice(1);
        const r = parseInt(h.slice(0, 2), 16);
        const g = parseInt(h.slice(2, 4), 16);
        const b = parseInt(h.slice(4, 6), 16);
        return 'rgba(' + r + ',' + g + ',' + b + ',' + alfa + ')';
    }

    // Luminância percebida (sRGB). Usada para escolher texto claro/escuro sobre fundos personalizados.
    function fundoEscuro(hex) {
        const h = cor(hex, '#ffffff').slice(1);
        const r = parseInt(h.slice(0, 2), 16) / 255;
        const g = parseInt(h.slice(2, 4), 16) / 255;
        const b = parseInt(h.slice(4, 6), 16) / 255;
        const linear = function (c) { return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        const lum = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
        return lum < 0.45;
    }

    function secaoAceitaFundoAvancado(sec) {
        return !!sec && PRESETS_FUNDO_AVANCADO.indexOf(sec.preset) >= 0;
    }

    function alinhamentoSecaoValido(valor) {
        return ALINHAMENTOS_SECAO.indexOf(valor) >= 0 ? valor : 'left';
    }

    function classeAlinhamentoSecao(sec) {
        const mapa = { left: 'esquerda', center: 'centro', right: 'direita' };
        return mapa[alinhamentoSecaoValido(sec && sec.alinhamento)];
    }

    // '' = fundo do preset; 'cor' | 'degrade' | 'imagem' = fundo próprio.
    // O campo antigo `fundo` (string) continua valendo como cor sólida.
    function tipoFundoSecao(sec) {
        if (!sec) return '';
        if (TIPOS_FUNDO_SECAO.indexOf(sec.fundoTipo) >= 0) return sec.fundoTipo;
        return sec.fundo ? 'cor' : '';
    }

    function corMediaHex(a, b) {
        const ca = cor(a, '#000000').slice(1);
        const cb = cor(b, '#000000').slice(1);
        let saida = '#';
        for (let i = 0; i < 6; i += 2) {
            const n = Math.round((parseInt(ca.slice(i, i + 2), 16) + parseInt(cb.slice(i, i + 2), 16)) / 2);
            saida += n.toString(16).padStart(2, '0');
        }
        return saida;
    }

    function urlCssImagem(url) {
        return 'url("' + String(url == null ? '' : url)
            .replace(/\\/g, '\\\\')
            .replace(/"/g, '\\"')
            .replace(/[\r\n]+/g, '') + '")';
    }

    // Estilo de fundo usado tanto no canvas quanto na exportação.
    // A imagem recebe um véu escuro para o texto claro continuar legível.
    function estiloFundoSecao(sec) {
        const tipo = tipoFundoSecao(sec);
        if (tipo === 'cor' && sec.fundo) {
            return { background: sec.fundo };
        }
        if (tipo === 'degrade') {
            const anguloBruto = parseInt(sec.gradienteAngulo, 10);
            const angulo = isFinite(anguloBruto) ? Math.min(360, Math.max(0, anguloBruto)) : 135;
            return {
                background: 'linear-gradient(' + angulo + 'deg, ' +
                    cor(sec.gradienteCor1, '#2563eb') + ' 0%, ' +
                    cor(sec.gradienteCor2, '#0f172a') + ' 100%)'
            };
        }
        if (tipo === 'imagem' && sec.fundoImagem) {
            const sobreBruto = parseInt(sec.fundoImagemSobreposicao, 10);
            const sobre = (isFinite(sobreBruto) ? Math.min(85, Math.max(0, sobreBruto)) : 55) / 100;
            return {
                backgroundImage: 'linear-gradient(rgba(15,23,42,' + sobre + '),rgba(15,23,42,' + sobre + ')), ' + urlCssImagem(sec.fundoImagem),
                backgroundPosition: 'center',
                backgroundSize: 'cover',
                backgroundRepeat: 'no-repeat'
            };
        }
        return null;
    }

    // Fundo de imagem sempre usa texto claro (com o véu escuro). No degradê, a média das duas cores decide.
    function fundoEscuroSecao(sec) {
        const tipo = tipoFundoSecao(sec);
        if (tipo === 'imagem') return !!sec.fundoImagem;
        if (tipo === 'degrade') return fundoEscuro(corMediaHex(sec.gradienteCor1, sec.gradienteCor2));
        if (tipo === 'cor') return fundoEscuro(sec.fundo);
        return false;
    }

    function estiloFundoInline(estilo) {
        if (!estilo) return '';
        return Object.keys(estilo).map(function (prop) {
            return prop.replace(/[A-Z]/g, function (m) { return '-' + m.toLowerCase(); }) + ':' + esc(estilo[prop]);
        }).join(';');
    }

    function tamanhoBotaoLink(valor) {
        return ['pequeno', 'medio', 'grande'].indexOf(valor) >= 0 ? valor : 'medio';
    }

    // Declarações CSS das cores escolhidas para o botão de um link (vazias = cor do tema/contraste).
    function estiloBotaoLink(b) {
        let estilo = '';
        if (b.btnFundo) estilo += 'background:' + b.btnFundo;
        if (b.btnTexto) estilo += (estilo ? ';' : '') + 'color:' + b.btnTexto;
        return estilo;
    }

    // Link opcional de uma etapa. O mesmo HTML vale para a prévia e para a exportação.
    function linkEtapaHTML(item, canvas) {
        const href = urlSegura(item && item.url);
        if (!href) return '';
        const externo = /^https?:\/\//i.test(href);
        const alvo = externo ? ' target="_blank" rel="noopener noreferrer"' : '';
        const classe = canvas ? 'apb-etapa-link' : 'blk-etapa-link';
        return '<a class="' + classe + '" href="' + esc(href) + '"' + alvo + '>' +
            esc((item && item.textoLink) || 'Saiba mais') + '</a>';
    }

    // Declarações inline só quando o bloco sai do padrão (tema, 132px, 175px, 100%).
    function estilosEtapas(b) {
        const altura = Math.min(240, Math.max(20, parseInt(b.altura, 10) || 132));
        const larguraEtapa = Math.min(320, Math.max(120, parseInt(b.larguraEtapa, 10) || 175));
        const largura = Math.min(100, Math.max(25, parseInt(b.largura, 10) || 100));
        const alinhamento = ['left', 'center', 'right'].indexOf(b.alinhamento) >= 0 ? b.alinhamento : 'left';
        let lista = '';
        let bloco = '';
        if (altura !== 132) lista += '--etapa-alt:' + altura + 'px;';
        if (larguraEtapa !== 175) lista += '--etapa-larg:' + larguraEtapa + 'px;';
        if (b.corAtiva && b.cor) {
            const escura = fundoEscuro(b.cor);
            lista += '--etapa-cor:' + b.cor + ';--etapa-fg:' + (escura ? '#ffffff' : '#0f172a') +
                ';--etapa-badge:' + (escura ? 'rgba(255,255,255,.22)' : 'rgba(15,23,42,.14)') + ';';
        }
        lista = lista.replace(/;$/, '');
        if (largura !== 100 || alinhamento !== 'left') {
            bloco = 'width:' + largura + '%';
            if (alinhamento === 'center') bloco += ';margin-left:auto;margin-right:auto';
            else if (alinhamento === 'right') bloco += ';margin-left:auto;margin-right:0';
        }
        return { lista: lista, bloco: bloco, compacta: altura < 80 };
    }

    // Atores: cor própria opcional (vazia = cor principal do tema) com contraste automático.
    function estilosAtor(item) {
        if (!item || !item.cor) return '';
        const escura = fundoEscuro(item.cor);
        return '--ator-cor:' + item.cor + ';--ator-fg:' + (escura ? '#ffffff' : '#0f172a') +
            ';--ator-soft:' + corRgba(item.cor, 0.08) + ';';
    }

    function camposImagemAtor(slot) {
        const n = Math.min(3, Math.max(1, parseInt(slot, 10) || 1));
        return { imagem: n === 1 ? 'imagem' : 'imagem' + n, legenda: n === 1 ? 'legenda' : 'legenda' + n, slot: n };
    }

    function campoAtorEfetivo(campo, slot) {
        if (campo === 'imagem' || campo === 'legenda') return camposImagemAtor(slot)[campo];
        return campo;
    }

    function slotsImagemAtor(item) {
        if (!item) return [];
        const slots = [];
        [1, 2, 3].forEach(function (n) {
            const c = camposImagemAtor(n);
            const src = urlImagemSegura(item[c.imagem]);
            if (src) slots.push({ slot: n, src: src, legenda: texto(item[c.legenda], 300) || '' });
        });
        return slots;
    }

    // Link opcional do ator. Mesmo HTML na prévia e na exportação.
    function linkAtorHTML(item, canvas) {
        const href = urlSegura(item && item.url);
        if (!href) return '';
        const externo = /^https?:\/\//i.test(href);
        const alvo = externo ? ' target="_blank" rel="noopener noreferrer"' : '';
        const classe = canvas ? 'apb-ator-link' : 'blk-ator-link';
        return '<a class="' + classe + '" href="' + esc(href) + '"' + alvo + '>' +
            esc((item && item.textoLink) || 'Saiba mais') + '</a>';
    }

    function idLightboxAtor(item, blocoId, slot) {
        const base = 'ampliar-ator-' + String(blocoId || '').replace(/[^a-zA-Z0-9_-]/g, '') + '-' +
            String((item && item.id) || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const n = Math.min(3, Math.max(1, parseInt(slot, 10) || 1));
        return n === 1 ? base : base + '-' + n;
    }

    // Até 3 miniaturas lado a lado na jornada recolhida; cada uma abre seu próprio lightbox.
    function atorPreviewHTML(item, canvas, blocoId) {
        const slots = slotsImagemAtor(item);
        if (!slots.length) return '';
        const minis = slots.map(function (s) {
            const rotuloLegenda = s.legenda ? esc(s.legenda) : '';
            const img = '<img src="' + esc(s.src) + '" alt="' + (rotuloLegenda || 'Imagem ' + s.slot + ' da jornada do ator') + '" loading="lazy">';
            const detalhes = (rotuloLegenda ? '<span class="' + (canvas ? 'apb-ator-mini-legenda' : 'blk-ator-mini-legenda') + '">' + rotuloLegenda + '</span>' : '') +
                '<span class="' + (canvas ? 'apb-ator-mini-ampliar' : 'blk-ator-mini-ampliar') + '">Ampliar</span>';
            if (canvas) {
                return '<span class="apb-ator-preview" title="Imagem ' + s.slot + ' — clique para ampliar">' + img + detalhes + '</span>';
            }
            return '<a class="blk-ator-preview" href="#' + idLightboxAtor(item, blocoId, s.slot) +
                '" aria-label="Ampliar imagem ' + s.slot + '">' + img + detalhes + '</a>';
        }).join('');
        return '<span class="' + (canvas ? 'apb-ator-previews' : 'blk-ator-previews') + '">' + minis + '</span>';
    }

    // Jornada aberta: as 3 imagens ficam pequenas e lado a lado, cada uma com legenda própria.
    function atorJornadaHTML(item, canvas, blocoId) {
        const slots = slotsImagemAtor(item);
        if (!slots.length) return '';
        const figuras = slots.map(function (s) {
            const rotuloLegenda = s.legenda ? esc(s.legenda) : '';
            const img = '<img src="' + esc(s.src) + '" alt="' + (rotuloLegenda || 'Imagem ' + s.slot + ' da jornada do ator') + '" loading="lazy">';
            if (canvas) {
                return '<figure class="apb-ator-jornada">' + img +
                    (rotuloLegenda ? '<figcaption>' + rotuloLegenda + '</figcaption>' : '') +
                    '<span class="apb-ator-ampliar">Clique para ampliar</span></figure>';
            }
            return '<figure class="blk-ator-jornada">' +
                '<a class="blk-ator-ampliar" href="#' + idLightboxAtor(item, blocoId, s.slot) +
                '" aria-label="Ampliar imagem ' + s.slot + '">' + img + '<span>Clique para ampliar</span></a>' +
                (rotuloLegenda ? '<figcaption>' + rotuloLegenda + '</figcaption>' : '') + '</figure>';
        }).join('');
        return '<div class="' + (canvas ? 'apb-ator-jornadas' : 'blk-ator-jornadas') + '">' + figuras + '</div>';
    }

    function atorLightboxHTML(item, blocoId) {
        return slotsImagemAtor(item).map(function (s) {
            const rotuloLegenda = s.legenda ? esc(s.legenda) : '';
            return '<div class="img-lightbox" id="' + idLightboxAtor(item, blocoId, s.slot) +
                '" role="dialog" aria-label="Imagem ' + s.slot + ' da jornada ampliada">' +
                '<a class="img-lightbox-fechar" href="#" aria-label="Fechar imagem ampliada">×</a>' +
                '<img src="' + esc(s.src) + '" alt="' + (rotuloLegenda || 'Imagem ' + s.slot + ' da jornada do ator') + '">' +
                (rotuloLegenda ? '<p class="img-lightbox-legenda">' + rotuloLegenda + '</p>' : '') +
                '</div>';
        }).join('');
    }

    // Cabeçalho do cartão: <details> nativo, com [+]/[-] trocados por CSS (sem script).
    function atorSumarioHTML(titulo, canvas, item, blocoId) {
        const p = canvas ? 'apb-ator' : 'blk-ator';
        const cartao = canvas ? 'apb-ator-cartao' : 'blk-ator-card';
        return '<summary class="' + p + '-sum">' +
            '<strong class="' + cartao + '">' + esc(titulo) + '</strong>' +
            '<span class="' + p + '-toggle" aria-hidden="true">' +
            '<span class="' + p + '-sinal ' + p + '-sinal--mais">[+]</span>' +
            '<span class="' + p + '-sinal ' + p + '-sinal--menos">[-]</span>' +
            '</span>' +
            atorPreviewHTML(item, canvas, blocoId) +
            '</summary>';
    }

    function fonteValida(nome) {
        return Object.prototype.hasOwnProperty.call(FONTES, nome) ? nome : 'Open Sans';
    }

    function urlSegura(valor) {
        const v = String(valor == null ? '' : valor).trim();
        if (!v) return '';
        if (/^#/.test(v)) return v.slice(0, 500);
        if (/^\.{1,2}\//.test(v) || /^\//.test(v)) return v.slice(0, 500);
        if (/^mailto:[^\s]+$/i.test(v) || /^tel:[^\s]+$/i.test(v)) return v.slice(0, 500);
        try {
            const u = new URL(v, window.location.href);
            if (u.protocol === 'http:' || u.protocol === 'https:') return v.slice(0, 2000);
        } catch (erro) { /* endereço inválido */ }
        return '';
    }

    function urlImagemSegura(valor) {
        const v = String(valor == null ? '' : valor).trim();
        if (!v) return '';
        if (/^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(v)) {
            return v.length <= LIMITES.imagem ? v : '';
        }
        return urlSegura(v);
    }

    // Aceita apenas links reconhecidos de YouTube/Vimeo e devolve o endereço do player.
    function videoEmbed(valor) {
        const v = String(valor == null ? '' : valor).trim();
        if (!v || v.length > 2000) return null;
        let m = v.match(/(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/watch\?(?:[^#]*&)?v=([A-Za-z0-9_-]{11})(?:[&#?]|$)/i);
        if (!m) m = v.match(/(?:https?:\/\/)?(?:www\.)?youtu\.be\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/i);
        if (!m) m = v.match(/(?:https?:\/\/)?(?:www\.)?youtube\.com\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/i);
        if (m) return { src: 'https://www.youtube.com/embed/' + m[1], servico: 'YouTube' };
        m = v.match(/(?:https?:\/\/)?(?:www\.)?player\.vimeo\.com\/video\/([0-9]+)(?:[/?#]|$)/i);
        if (!m) m = v.match(/(?:https?:\/\/)?(?:www\.)?vimeo\.com\/([0-9]+)(?:[/?#]|$)/i);
        if (m) return { src: 'https://player.vimeo.com/video/' + m[1], servico: 'Vimeo' };
        return null;
    }

    function urlVideoSegura(valor) {
        const v = String(valor == null ? '' : valor).trim();
        return videoEmbed(v) ? v.slice(0, 2000) : '';
    }

    function normalizarFamilia(valor) {
        return String(valor == null ? '' : valor)
            .replace(/["']/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    // Só aceita as fontes oferecidas pela barra/tema; devolve o stack canônico.
    function familiaFontePermitida(valor) {
        const alvo = normalizarFamilia(valor);
        if (!alvo) return '';
        const nomes = Object.keys(FONTES);
        for (let i = 0; i < nomes.length; i++) {
            const stack = FONTES[nomes[i]].stack;
            if (normalizarFamilia(stack) === alvo) return stack;
            if (normalizarFamilia(stack.split(',')[0]) === alvo) return stack;
        }
        return '';
    }

    // Aceita #rgb, #rrggbb e rgb()/rgba(); sempre devolve #rrggbb.
    function corCss(valor) {
        const v = String(valor == null ? '' : valor).trim().toLowerCase();
        const m = v.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+%?)?\s*\)$/);
        if (m) {
            return '#' + [m[1], m[2], m[3]].map(function (n) {
                return ('0' + Math.min(255, parseInt(n, 10)).toString(16)).slice(-2);
            }).join('');
        }
        return cor(v, '');
    }

    // Só o botão inline pode guardar aparência própria; ele continua usando a classe richtext-btn.
    const PROPS_APARENCIA_BOTAO = [
        'background-color', 'color', 'border-radius', 'padding', 'font-size', 'font-weight',
        'border-color', 'border-width', 'border-style'
    ];

    function valorAparenciaBotao(prop, val) {
        const v = String(val == null ? '' : val).trim();
        if (prop === 'background-color' || prop === 'color' || prop === 'border-color') {
            return corCss(v);
        }
        if (prop === 'border-radius') {
            const m = v.match(/^(\d{1,4})(px|%)?$/i);
            if (!m) return '';
            const n = parseInt(m[1], 10);
            if (m[2] === '%') return Math.min(50, n) + '%';
            return Math.min(999, n) + 'px';
        }
        if (prop === 'padding') {
            if (!/^\d{1,2}px(?:\s+\d{1,2}px){0,3}$/i.test(v)) return '';
            const partes = v.toLowerCase().split(/\s+/).map(function (parte) {
                return parseInt(parte, 10);
            });
            if (partes.some(function (n) { return n > 60; })) return '';
            return partes.map(function (n) { return n + 'px'; }).join(' ');
        }
        if (prop === 'font-size') {
            const m = v.match(/^(\d{1,2})px$/i);
            if (!m) return '';
            const n = parseInt(m[1], 10);
            if (n < 8 || n > 40) return '';
            return n + 'px';
        }
        if (prop === 'font-weight') {
            const w = v.toLowerCase();
            if (w === 'normal') return '400';
            if (w === 'bold') return '700';
            if (w === '400' || w === '600' || w === '700') return w;
            return '';
        }
        if (prop === 'border-width') {
            const m = v.match(/^(\d{1,2})px$/i);
            if (!m) return '';
            const n = parseInt(m[1], 10);
            if (n > 12) return '';
            return n + 'px';
        }
        if (prop === 'border-style') {
            return /^(none|solid|dashed|dotted)$/i.test(v) ? v.toLowerCase() : '';
        }
        return '';
    }

    // Mantém apenas color/font-family em qualquer elemento e, no botão inline, também a aparência segura.
    function estiloPermitido(valor, permitirAparenciaBotao) {
        const bruto = String(valor == null ? '' : valor);
        if (!bruto) return '';
        const partes = [];
        bruto.split(';').forEach(function (declaracao) {
            const corte = declaracao.indexOf(':');
            if (corte < 0) return;
            const prop = declaracao.slice(0, corte).trim().toLowerCase();
            const val = declaracao.slice(corte + 1).trim();
            if (prop === 'color') {
                const c = corCss(val);
                if (c) partes.push('color:' + c);
            } else if (prop === 'font-family') {
                const familia = familiaFontePermitida(val);
                if (familia) partes.push('font-family:' + familia);
            } else if (permitirAparenciaBotao && PROPS_APARENCIA_BOTAO.indexOf(prop) >= 0) {
                const seguro = valorAparenciaBotao(prop, val);
                if (seguro) partes.push(prop + ':' + seguro);
            }
        });
        return partes.join(';');
    }

    function sanitizarHTML(valor) {
        const bruto = String(valor == null ? '' : valor);
        if (!bruto) return '';
        const tpl = document.createElement('template');
        tpl.innerHTML = bruto;
        const saida = document.createElement('div');
        function percorrer(no, destino) {
            if (no.nodeType === 3) {
                destino.appendChild(document.createTextNode(no.nodeValue));
                return;
            }
            if (no.nodeType !== 1) return;
            const tag = no.tagName.toLowerCase();
            if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed' ||
                tag === 'link' || tag === 'meta' || tag === 'svg' || tag === 'math' || tag === 'template' ||
                tag === 'noscript' || tag === 'form' || tag === 'input' || tag === 'button' || tag === 'textarea' ||
                tag === 'select' || tag === 'option' || tag === 'video' || tag === 'audio' || tag === 'source' ||
                tag === 'canvas' || tag === 'img' || tag === 'picture') {
                return;
            }
            // <font> é legado: converte face/color para um <span> com style filtrado.
            if (tag === 'font') {
                const span = document.createElement('span');
                const estilos = [];
                const familia = familiaFontePermitida(no.getAttribute('face'));
                if (familia) estilos.push('font-family:' + familia);
                const c = corCss(no.getAttribute('color'));
                if (c) estilos.push('color:' + c);
                if (estilos.length) span.setAttribute('style', estilos.join(';'));
                Array.prototype.forEach.call(no.childNodes, function (filho) { percorrer(filho, span); });
                destino.appendChild(span);
                return;
            }
            if (!TAGS_PERMITIDAS.has(tag)) {
                Array.prototype.forEach.call(no.childNodes, function (filho) { percorrer(filho, destino); });
                return;
            }
            const el = document.createElement(tag);
            const ehBotaoInline = tag === 'a' &&
                (no.getAttribute('class') || '').split(/\s+/).indexOf('richtext-btn') >= 0;
            const estilo = estiloPermitido(no.getAttribute('style'), ehBotaoInline);
            if (estilo) el.setAttribute('style', estilo);
            if (tag === 'a') {
                const href = urlSegura(no.getAttribute('href'));
                if (href) el.setAttribute('href', href);
                if (ehBotaoInline) {
                    el.setAttribute('class', 'richtext-btn');
                }
                if (no.getAttribute('target') === '_blank') {
                    el.setAttribute('target', '_blank');
                    el.setAttribute('rel', 'noopener noreferrer');
                }
            }
            Array.prototype.forEach.call(no.childNodes, function (filho) { percorrer(filho, el); });
            destino.appendChild(el);
        }
        Array.prototype.forEach.call(tpl.content.childNodes, function (no) { percorrer(no, saida); });
        return saida.innerHTML.slice(0, LIMITES.html);
    }

    function idUnico(valor, prefixo, usados) {
        let id = String(valor == null ? '' : valor).trim();
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || usados.has(id)) id = uid(prefixo);
        while (usados.has(id)) id = uid(prefixo);
        usados.add(id);
        return id;
    }

    function criarPagina(nome) {
        const titulo = texto(nome, 120).trim() || 'Minha página';
        return {
            id: uid('pg'),
            nome: titulo,
            slug: slugify(titulo),
            seo: { titulo: '', descricao: '' },
            secoesExpandidas: false,
            tema: { primaria: '#2563eb', fundo: '#ffffff', texto: '#1e293b', fonte: 'Open Sans', largura: 1080 },
            secoes: [],
            menuSecoes: { ativo: true, itens: [] },
            criadoEm: agora(),
            atualizadoEm: agora()
        };
    }

    function criarBloco(tipo, dados) {
        const base = { id: uid('blk'), tipo: tipo };
        const extra = {
            texto: { html: '<p>Escreva seu texto aqui.</p>', alinhamento: 'left' },
            titulo: { texto: 'Novo título', nivel: 'h3', alinhamento: 'left' },
            imagem: {
                src: '', alt: '', legenda: '', largura: 100, alinhamento: 'center', pequena: false,
                textoLado: '', textoLadoAtivo: false,
                imgLadoSrc: '', imgLadoAlt: '', imgLadoLegenda: '', imgLadoAtivo: false, imgLadoAmpliavel: false, imgLadoPequena: false, imgLadoLargura: 100
            },
            video: { url: '', largura: 100, alinhamento: 'center' },
            etapas: {
                itens: [
                    { id: uid('et'), titulo: 'Inscrição no site', descricao: 'Acesse o site indicado pela instituição e faça sua inscrição.', url: '', textoLink: 'Abrir site' },
                    { id: uid('et'), titulo: 'Documentos', descricao: 'Separe RG/CPF, comprovante de residência, histórico escolar e declaração de matrícula.', url: '', textoLink: 'Ver documentos' },
                    { id: uid('et'), titulo: 'Análise da inscrição', descricao: 'A instituição confere os dados e confirma a vaga disponível.', url: '', textoLink: '' },
                    { id: uid('et'), titulo: 'Contratação', descricao: 'Assine o termo de compromisso com a empresa e a instituição de ensino.', url: '', textoLink: '' },
                    { id: uid('et'), titulo: 'Início do estágio', descricao: 'Comece as atividades e registre os relatórios no sistema.', url: '', textoLink: '' }
                ],
                corAtiva: false,
                cor: '',
                altura: 132,
                larguraEtapa: 175,
                largura: 100,
                alinhamento: 'left'
            },
            // Começa vazio: os atores são adicionados pelo painel.
            atores: { itens: [] },
            link: { texto: 'Saiba mais', href: '', novaAba: true, estilo: 'botao', alinhamento: 'left', btnTamanho: 'medio', btnFundo: '', btnTexto: '', textoLado: '', textoLadoAtivo: false },
            lista: { html: '<ul><li>Primeiro item</li><li>Segundo item</li></ul>', alinhamento: 'left' },
            citacao: { html: '<p>Uma ideia que merece destaque.</p>', autor: '', alinhamento: 'left', fundoAtivo: false, fundo: '' },
            divisor: {},
            espacador: { altura: 32 }
        }[tipo] || {};
        return Object.assign(base, extra, dados || {});
    }

    function criarSecao(preset) {
        const tipo = PRESETS[preset] ? preset : 'conteudo';
        const secao = {
            id: uid('sec'),
            titulo: 'Nova seção',
            subtitulo: '',
            preset: tipo,
            ancora: '',
            blocos: [],
            fundo: '',
            fundoTipo: '',
            alinhamento: tipo === 'hero' ? 'center' : 'left',
            gradienteCor1: '#2563eb',
            gradienteCor2: '#0f172a',
            gradienteAngulo: 135,
            fundoImagem: '',
            fundoImagemSobreposicao: 55
        };
        if (tipo === 'hero') {
            secao.titulo = 'Um título que resume a página';
            secao.subtitulo = 'Explique em uma frase o que o visitante vai encontrar aqui.';
            secao.blocos = [criarBloco('link', { texto: 'Começar agora', href: '#', estilo: 'botao', alinhamento: 'center' })];
        } else if (tipo === 'destaque') {
            secao.titulo = 'Destaque';
            secao.blocos = [criarBloco('texto', { html: '<p>Use esta faixa para dar ênfase a uma informação importante.</p>' })];
        } else {
            secao.blocos = [criarBloco('texto')];
        }
        return secao;
    }

    function estadoInicial() {
        const pg = criarPagina('Minha página');
        return { versao: VERSAO, atualId: pg.id, paginas: [pg], menu: menuPadrao([pg]) };
    }

    // Aparência do menu de seções (por página). O menu do site não usa estas funções.
    function estiloMenuSecoesPadrao(gap) {
        return {
            forma: 'link', alinhamento: 'left', gap: gap || 16,
            fundo: '', texto: '', bordaCor: '', bordaLargura: 2, raio: 8,
            hoverFundo: '', hoverTexto: '', hoverBorda: '',
            efeito: '', coresAtivo: false
        };
    }

    function normalizarEstiloMenuSecoes(bruto, gapPadrao) {
        const base = estiloMenuSecoesPadrao(gapPadrao);
        const f = bruto && typeof bruto === 'object' ? bruto : {};
        const numero = function (v, padrao, min, max) {
            const n = parseInt(v, 10);
            return isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
        };
        return {
            forma: f.forma === 'pilula' || f.forma === 'botao' ? f.forma : base.forma,
            alinhamento: f.alinhamento === 'center' || f.alinhamento === 'right' ? f.alinhamento : base.alinhamento,
            efeito: ['sublinhado', 'elevar', 'sombra'].indexOf(f.efeito) >= 0 ? f.efeito : '',
            gap: numero(f.gap, base.gap, 0, 48),
            bordaLargura: numero(f.bordaLargura, base.bordaLargura, 0, 4),
            raio: numero(f.raio, base.raio, 0, 30),
            fundo: cor(f.fundo, ''),
            texto: cor(f.texto, ''),
            bordaCor: cor(f.bordaCor, ''),
            hoverFundo: cor(f.hoverFundo, ''),
            hoverTexto: cor(f.hoverTexto, ''),
            hoverBorda: cor(f.hoverBorda, ''),
            coresAtivo: f.coresAtivo === true
        };
    }

    // Escurece uma cor hexadecimal para gerar o tom padrão de hover.
    function escurecerCor(hex, fator) {
        const h = cor(hex, '#2563eb').slice(1);
        const partes = [0, 2, 4].map(function (i) {
            const n = Math.round(parseInt(h.slice(i, i + 2), 16) * (fator || 0.85));
            return Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
        });
        return '#' + partes.join('');
    }

    // Mistura a cor com branco para gerar um fundo suave inicial (ex.: citação).
    function clarearCor(hex, fator) {
        const mistura = fator == null ? 0.9 : fator;
        const h = cor(hex, '#2563eb').slice(1);
        const partes = [0, 2, 4].map(function (i) {
            const n = parseInt(h.slice(i, i + 2), 16);
            const v = Math.round(n + (255 - n) * mistura);
            return Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
        });
        return '#' + partes.join('');
    }

    // Cores iniciais ao ligar "Personalizar cores": imitam o tema para a forma escolhida.
    function padraoCoresMenuSecoes(estilo, pg) {
        const e = estilo || estiloMenuSecoesPadrao(16);
        const primaria = (pg && pg.tema && cor(pg.tema.primaria, '#2563eb')) || '#2563eb';
        const fundoPg = (pg && pg.tema && cor(pg.tema.fundo, '#ffffff')) || '#ffffff';
        const textoPg = (pg && pg.tema && cor(pg.tema.texto, '#1e293b')) || '#1e293b';
        if (e.forma === 'link') {
            return {
                fundo: fundoPg,
                texto: textoPg,
                bordaCor: primaria,
                hoverFundo: '#eef2ff',
                hoverTexto: primaria,
                hoverBorda: primaria
            };
        }
        return {
            fundo: primaria,
            texto: '#ffffff',
            bordaCor: primaria,
            hoverFundo: escurecerCor(primaria, 0.85),
            hoverTexto: '#ffffff',
            hoverBorda: escurecerCor(primaria, 0.85)
        };
    }

    function preencherCoresMenuSecoes(estilo, pg) {
        const pad = padraoCoresMenuSecoes(estilo, pg);
        ['fundo', 'texto', 'bordaCor', 'hoverFundo', 'hoverTexto', 'hoverBorda'].forEach(function (chave) {
            if (!estilo[chave]) estilo[chave] = pad[chave];
        });
    }

    // Aplica uma propriedade do inspector ao objeto de estilo do menu de seções.
    function aplicarPropEstiloMenuSecoes(estilo, chave, valor, pg) {
        const v = String(valor == null ? '' : valor);
        const numero = function (padrao, min, max) {
            const n = parseInt(v, 10);
            return isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao;
        };
        switch (chave) {
            case 'Forma':
                estilo.forma = (v === 'pilula' || v === 'botao') ? v : 'link';
                return true;
            case 'Alinhamento':
                estilo.alinhamento = (v === 'center' || v === 'right') ? v : 'left';
                return true;
            case 'Gap':
                estilo.gap = numero(estilo.gap, 0, 48);
                return true;
            case 'Efeito':
                estilo.efeito = ['sublinhado', 'elevar', 'sombra'].indexOf(v) >= 0 ? v : '';
                return true;
            case 'BordaLargura':
                estilo.bordaLargura = numero(estilo.bordaLargura, 0, 4);
                return true;
            case 'Raio':
                estilo.raio = numero(estilo.raio, 0, 30);
                return true;
            case 'CoresAtivo':
                estilo.coresAtivo = !!valor;
                if (estilo.coresAtivo) preencherCoresMenuSecoes(estilo, pg);
                return true;
            case 'Fundo':
                estilo.fundo = cor(v, '');
                return true;
            case 'Texto':
                estilo.texto = cor(v, '');
                return true;
            case 'Borda':
                estilo.bordaCor = cor(v, '');
                return true;
            case 'HoverFundo':
                estilo.hoverFundo = cor(v, '');
                return true;
            case 'HoverTexto':
                estilo.hoverTexto = cor(v, '');
                return true;
            case 'HoverBorda':
                estilo.hoverBorda = cor(v, '');
                return true;
            default:
                return false;
        }
    }

    function classesMenuSecoes(estilo) {
        const e = estilo || estiloMenuSecoesPadrao(16);
        const efeito = e.efeito ? ' menu-efeito-' + e.efeito : '';
        const efeitoCanvas = e.efeito ? ' apb-menu-efeito-' + e.efeito : '';
        return {
            html: 'menu-estilo-' + e.forma + ' menu-alinhar-' + e.alinhamento + efeito,
            canvas: 'apb-menu-estilo-' + e.forma + ' apb-menu-alinhar-' + e.alinhamento + efeitoCanvas
        };
    }

    function estiloMenuSecoesCss(estilo) {
        const e = estilo || estiloMenuSecoesPadrao(16);
        const p = [
            '--menu-gap:' + e.gap + 'px',
            '--menu-raio:' + e.raio + 'px',
            '--menu-borda-largura:' + e.bordaLargura + 'px'
        ];
        if (e.coresAtivo) {
            if (e.fundo) p.push('--menu-fundo:' + e.fundo);
            if (e.texto) p.push('--menu-texto:' + e.texto);
            if (e.bordaCor) p.push('--menu-borda:' + e.bordaCor);
            if (e.hoverFundo) p.push('--menu-hover-fundo:' + e.hoverFundo);
            if (e.hoverTexto) p.push('--menu-hover-texto:' + e.hoverTexto);
            if (e.hoverBorda) p.push('--menu-hover-borda:' + e.hoverBorda);
        }
        return p.join(';');
    }

    function estiloMenuSecoesAttr(estilo) {
        return ' style="' + estiloMenuSecoesCss(estilo) + '"';
    }

    function menuPadrao(paginas) {
        return {
            ativo: true,
            titulo: '',
            itens: (paginas || []).map(function (p) {
                return { paginaId: p.id, texto: p.nome, visivel: true };
            })
        };
    }

    function normalizarMenu(bruto, paginas) {
        const lista = paginas || [];
        const porId = {};
        lista.forEach(function (p) { porId[p.id] = p; });
        const fonte = (bruto && typeof bruto === 'object') ? bruto : {};
        const itens = [];
        const usados = new Set();
        if (Array.isArray(fonte.itens)) {
            fonte.itens.forEach(function (item) {
                const pid = item && item.paginaId;
                if (!pid || !porId[pid] || usados.has(pid)) return;
                usados.add(pid);
                itens.push({
                    paginaId: pid,
                    texto: texto(item.texto, 120) || porId[pid].nome,
                    visivel: item.visivel !== false
                });
            });
        }
        // Páginas novas entram automaticamente no fim do menu.
        lista.forEach(function (p) {
            if (usados.has(p.id)) return;
            usados.add(p.id);
            itens.push({ paginaId: p.id, texto: p.nome, visivel: true });
        });
        return {
            ativo: fonte.ativo !== false,
            titulo: texto(fonte.titulo, 120),
            itens: itens
        };
    }

    function itemMenu(paginaId) {
        if (!estado || !estado.menu || !Array.isArray(estado.menu.itens)) return null;
        return estado.menu.itens.find(function (item) { return item.paginaId === paginaId; }) || null;
    }

    function adicionarItemMenu(paginaId, textoItem, depoisDe) {
        if (!estado) return;
        if (!estado.menu) estado.menu = menuPadrao(estado.paginas || []);
        if (itemMenu(paginaId)) return;
        const item = { paginaId: paginaId, texto: texto(textoItem, 120) || 'Página', visivel: true };
        let indice = estado.menu.itens.length;
        if (depoisDe) {
            const i = estado.menu.itens.findIndex(function (x) { return x.paginaId === depoisDe; });
            if (i >= 0) indice = i + 1;
        }
        estado.menu.itens.splice(indice, 0, item);
    }

    function removerItemMenu(paginaId) {
        if (!estado || !estado.menu || !Array.isArray(estado.menu.itens)) return;
        estado.menu.itens = estado.menu.itens.filter(function (item) { return item.paginaId !== paginaId; });
    }

    function menuItensVisiveis() {
        if (!estado || !estado.menu || !estado.menu.ativo) return [];
        const paginas = estado.paginas || [];
        return (estado.menu.itens || []).filter(function (item) {
            return item.visivel !== false && paginas.some(function (p) { return p.id === item.paginaId; });
        });
    }

    function paginaPorId(id) {
        return (estado && estado.paginas ? estado.paginas : []).find(function (p) { return p.id === id; }) || null;
    }

    function rotuloSecaoPadrao(pg, sec) {
        if (!sec) return 'Seção';
        if (sec.titulo) return sec.titulo;
        const i = pg && Array.isArray(pg.secoes) ? pg.secoes.indexOf(sec) : -1;
        return i >= 0 ? 'Seção ' + (i + 1) : 'Seção';
    }

    function ancoraUnica(pg, base, ignorarId) {
        const usados = new Set();
        (pg && pg.secoes ? pg.secoes : []).forEach(function (s) {
            if (s.id !== ignorarId && s.ancora) usados.add(s.ancora);
        });
        let raiz = slugify(base || 'secao');
        if (raiz === 'pagina') raiz = 'secao';
        let ancora = raiz;
        let n = 2;
        while (usados.has(ancora)) {
            ancora = raiz + '-' + n;
            n += 1;
        }
        return ancora;
    }

    function garantirAncoraSecao(pg, sec) {
        if (!pg || !sec) return '';
        if (!sec.ancora) {
            const base = sec.titulo || (PRESETS[sec.preset] ? PRESETS[sec.preset].nome : 'secao');
            sec.ancora = ancoraUnica(pg, base, sec.id);
        }
        return sec.ancora;
    }

    function menuSecoesPadrao(pg) {
        const secoes = pg && Array.isArray(pg.secoes) ? pg.secoes : [];
        return {
            ativo: true,
            estilo: estiloMenuSecoesPadrao(16),
            itens: secoes.map(function (sec) {
                return { secaoId: sec.id, texto: rotuloSecaoPadrao(pg, sec), visivel: true };
            })
        };
    }

    function garantirAncorasUnicas(pg) {
        const usados = new Set();
        (pg && Array.isArray(pg.secoes) ? pg.secoes : []).forEach(function (sec) {
            if (!sec.ancora) return;
            const base = sec.ancora;
            let ancora = base;
            let n = 2;
            while (usados.has(ancora)) {
                ancora = base + '-' + n;
                n += 1;
            }
            sec.ancora = ancora;
            usados.add(ancora);
        });
    }

    function normalizarMenuSecoes(bruto, pg) {
        garantirAncorasUnicas(pg);
        const secoes = pg && Array.isArray(pg.secoes) ? pg.secoes : [];
        const porId = {};
        secoes.forEach(function (sec) { porId[sec.id] = sec; });
        const fonte = (bruto && typeof bruto === 'object') ? bruto : {};
        const itens = [];
        const usados = new Set();
        if (Array.isArray(fonte.itens)) {
            fonte.itens.forEach(function (item) {
                const sid = item && item.secaoId;
                if (!sid || !porId[sid] || usados.has(sid)) return;
                usados.add(sid);
                const sec = porId[sid];
                garantirAncoraSecao(pg, sec);
                itens.push({
                    secaoId: sid,
                    texto: texto(item.texto, 120) || rotuloSecaoPadrao(pg, sec),
                    visivel: item.visivel !== false
                });
            });
        }
        // Seções novas entram automaticamente no fim do menu.
        secoes.forEach(function (sec) {
            if (usados.has(sec.id)) return;
            usados.add(sec.id);
            garantirAncoraSecao(pg, sec);
            itens.push({ secaoId: sec.id, texto: rotuloSecaoPadrao(pg, sec), visivel: true });
        });
        return {
            ativo: fonte.ativo !== false,
            estilo: normalizarEstiloMenuSecoes(fonte.estilo, 16),
            itens: itens
        };
    }

    function itemMenuSecao(pg, secaoId) {
        if (!pg || !pg.menuSecoes || !Array.isArray(pg.menuSecoes.itens)) return null;
        return pg.menuSecoes.itens.find(function (item) { return item.secaoId === secaoId; }) || null;
    }

    function adicionarItemMenuSecao(pg, secaoId, depoisDe) {
        if (!pg) return;
        if (!pg.menuSecoes || !Array.isArray(pg.menuSecoes.itens)) pg.menuSecoes = menuSecoesPadrao(pg);
        if (itemMenuSecao(pg, secaoId)) return;
        const sec = (pg.secoes || []).find(function (s) { return s.id === secaoId; });
        if (!sec) return;
        garantirAncoraSecao(pg, sec);
        const item = { secaoId: secaoId, texto: rotuloSecaoPadrao(pg, sec), visivel: true };
        let indice = pg.menuSecoes.itens.length;
        if (depoisDe) {
            const i = pg.menuSecoes.itens.findIndex(function (x) { return x.secaoId === depoisDe; });
            if (i >= 0) indice = i + 1;
        }
        pg.menuSecoes.itens.splice(indice, 0, item);
    }

    function removerItemMenuSecao(pg, secaoId) {
        if (!pg || !pg.menuSecoes || !Array.isArray(pg.menuSecoes.itens)) return;
        pg.menuSecoes.itens = pg.menuSecoes.itens.filter(function (item) { return item.secaoId !== secaoId; });
    }

    function menuSecoesVisiveis(pg) {
        if (!pg || !pg.menuSecoes || pg.menuSecoes.ativo === false || !Array.isArray(pg.menuSecoes.itens)) return [];
        return pg.menuSecoes.itens.filter(function (item) {
            return item.visivel !== false && (pg.secoes || []).some(function (s) { return s.id === item.secaoId; });
        });
    }

    function sincronizarRotuloMenuSecao(pg, sec, velhoTitulo, velhoRotulo) {
        const item = itemMenuSecao(pg, sec.id);
        if (!item) return;
        if (!item.texto || item.texto === velhoTitulo || item.texto === velhoRotulo) {
            item.texto = rotuloSecaoPadrao(pg, sec);
        }
    }

    function normalizarBloco(bruto, usados) {
        if (!bruto || typeof bruto !== 'object') return null;
        const tipo = Object.prototype.hasOwnProperty.call(TIPOS_BLOCO, bruto.tipo) ? bruto.tipo : 'texto';
        const b = criarBloco(tipo);
        b.id = idUnico(bruto.id, 'blk', usados);
        const alinhamento = ['left', 'center', 'right'].indexOf(bruto.alinhamento) >= 0 ? bruto.alinhamento : 'left';
        if (tipo === 'texto' || tipo === 'lista' || tipo === 'citacao') {
            b.html = sanitizarHTML(bruto.html);
            b.alinhamento = alinhamento;
            if (tipo === 'citacao') {
                b.autor = texto(bruto.autor, 160);
                b.fundoAtivo = bruto.fundoAtivo === true;
                b.fundo = b.fundoAtivo ? cor(bruto.fundo, '#eef2ff') : '';
            }
            if (tipo === 'lista' && !b.html) b.html = '<ul><li>Novo item</li></ul>';
        } else if (tipo === 'titulo') {
            b.texto = texto(bruto.texto, 500) || 'Novo título';
            b.nivel = ['h2', 'h3', 'h4'].indexOf(bruto.nivel) >= 0 ? bruto.nivel : 'h3';
            b.alinhamento = alinhamento;
        } else if (tipo === 'imagem') {
            b.src = urlImagemSegura(bruto.src);
            b.alt = texto(bruto.alt, 300);
            b.legenda = texto(bruto.legenda, 300);
            b.largura = Math.min(100, Math.max(15, parseInt(bruto.largura, 10) || 100));
            b.pequena = bruto.pequena === true;
            b.textoLado = sanitizarHTML(bruto.textoLado);
            b.imgLadoSrc = urlImagemSegura(bruto.imgLadoSrc);
            b.imgLadoAlt = texto(bruto.imgLadoAlt, 300);
            b.imgLadoLegenda = texto(bruto.imgLadoLegenda, 300);
            b.imgLadoAmpliavel = bruto.imgLadoAmpliavel === true;
            b.imgLadoPequena = bruto.imgLadoPequena === true;
            b.imgLadoLargura = Math.min(100, Math.max(15, parseInt(bruto.imgLadoLargura, 10) || 100));
            if (b.imgLadoPequena && b.imgLadoLargura >= 100) b.imgLadoLargura = 40;
            b.textoLadoAtivo = bruto.textoLadoAtivo === true;
            b.imgLadoAtivo = bruto.imgLadoAtivo === true && !b.textoLadoAtivo;
            if ((b.textoLadoAtivo || b.imgLadoAtivo) && b.largura > 70) b.largura = 70;
            b.alinhamento = alinhamento;
        } else if (tipo === 'etapas') {
            const vistosItens = new Set();
            b.itens = (Array.isArray(bruto.itens) ? bruto.itens : []).slice(0, LIMITES.itensEtapas).map(function (it) {
                if (!it || typeof it !== 'object') return null;
                return {
                    id: idUnico(it.id, 'et', vistosItens),
                    titulo: texto(it.titulo, 120),
                    descricao: texto(it.descricao, 500),
                    url: urlSegura(it.url),
                    textoLink: texto(it.textoLink, 80)
                };
            }).filter(Boolean);
            b.cor = cor(bruto.cor, '');
            b.corAtiva = bruto.corAtiva === true && !!b.cor;
            b.altura = Math.min(240, Math.max(20, parseInt(bruto.altura, 10) || 132));
            b.larguraEtapa = Math.min(320, Math.max(120, parseInt(bruto.larguraEtapa, 10) || 175));
            b.largura = Math.min(100, Math.max(25, parseInt(bruto.largura, 10) || 100));
            b.alinhamento = alinhamento;
        } else if (tipo === 'atores') {
            const vistosAtores = new Set();
            b.itens = (Array.isArray(bruto.itens) ? bruto.itens : []).slice(0, LIMITES.itensAtores).map(function (it) {
                if (!it || typeof it !== 'object') return null;
                return {
                    id: idUnico(it.id, 'at', vistosAtores),
                    titulo: texto(it.titulo, 120),
                    descricao: texto(it.descricao, 600),
                    cor: cor(it.cor, ''),
                    imagem: urlImagemSegura(it.imagem),
                    legenda: texto(it.legenda, 300),
                    imagem2: urlImagemSegura(it.imagem2),
                    legenda2: texto(it.legenda2, 300),
                    imagem3: urlImagemSegura(it.imagem3),
                    legenda3: texto(it.legenda3, 300),
                    url: urlSegura(it.url),
                    textoLink: texto(it.textoLink, 80)
                };
            }).filter(Boolean);
        } else if (tipo === 'video') {
            b.url = urlVideoSegura(bruto.url);
            b.largura = Math.min(100, Math.max(25, parseInt(bruto.largura, 10) || 100));
            b.alinhamento = alinhamento;
        } else if (tipo === 'link') {
            b.texto = texto(bruto.texto, 200) || 'Saiba mais';
            b.href = urlSegura(bruto.href);
            b.novaAba = bruto.novaAba !== false;
            b.estilo = bruto.estilo === 'link' ? 'link' : 'botao';
            b.alinhamento = alinhamento;
            b.btnTamanho = tamanhoBotaoLink(bruto.btnTamanho);
            b.btnFundo = cor(bruto.btnFundo, '');
            b.btnTexto = cor(bruto.btnTexto, '');
            b.textoLado = sanitizarHTML(bruto.textoLado);
            b.textoLadoAtivo = bruto.textoLadoAtivo === true;
        } else if (tipo === 'espacador') {
            b.altura = Math.min(200, Math.max(8, parseInt(bruto.altura, 10) || 32));
        }
        return b;
    }

    function normalizarSecao(bruto, usadosSecoes) {
        if (!bruto || typeof bruto !== 'object') return null;
        const secao = criarSecao(PRESETS[bruto.preset] ? bruto.preset : 'conteudo');
        secao.id = idUnico(bruto.id, 'sec', usadosSecoes);
        secao.titulo = texto(bruto.titulo, 200);
        secao.subtitulo = texto(bruto.subtitulo, 400);
        secao.preset = PRESETS[bruto.preset] ? bruto.preset : 'conteudo';
        secao.ancora = slugify(bruto.ancora || '');
        if (secao.ancora === 'pagina') secao.ancora = '';
        secao.fundo = cor(bruto.fundo, '');
        secao.fundoTipo = TIPOS_FUNDO_SECAO.indexOf(bruto.fundoTipo) >= 0
            ? bruto.fundoTipo
            : (secao.fundo ? 'cor' : '');
        if (!secaoAceitaFundoAvancado(secao) && (secao.fundoTipo === 'degrade' || secao.fundoTipo === 'imagem')) {
            secao.fundoTipo = secao.fundo ? 'cor' : '';
        }
        if (secao.fundoTipo === 'cor' && !secao.fundo) secao.fundo = '#ffffff';
        secao.alinhamento = ALINHAMENTOS_SECAO.indexOf(bruto.alinhamento) >= 0
            ? bruto.alinhamento
            : (secao.preset === 'hero' ? 'center' : 'left');
        const angulo = parseInt(bruto.gradienteAngulo, 10);
        secao.gradienteCor1 = cor(bruto.gradienteCor1, '#2563eb');
        secao.gradienteCor2 = cor(bruto.gradienteCor2, '#0f172a');
        secao.gradienteAngulo = isFinite(angulo) ? Math.min(360, Math.max(0, angulo)) : 135;
        secao.fundoImagem = urlImagemSegura(bruto.fundoImagem);
        const sobreposicao = parseInt(bruto.fundoImagemSobreposicao, 10);
        secao.fundoImagemSobreposicao = isFinite(sobreposicao) ? Math.min(85, Math.max(0, sobreposicao)) : 55;
        secao.blocos = [];
        const usadosBlocos = new Set();
        if (Array.isArray(bruto.blocos)) {
            bruto.blocos.slice(0, LIMITES.blocos).forEach(function (b) {
                const nb = normalizarBloco(b, usadosBlocos);
                if (nb) secao.blocos.push(nb);
            });
        }
        return secao;
    }

    function normalizarPagina(bruto, usadosPaginas) {
        if (!bruto || typeof bruto !== 'object') return null;
        const padrao = criarPagina(bruto.nome);
        const pg = {
            id: idUnico(bruto.id, 'pg', usadosPaginas),
            nome: texto(bruto.nome, 120).trim() || padrao.nome,
            slug: slugify(bruto.slug || bruto.nome || padrao.nome),
            seo: {
                titulo: texto(bruto.seo && bruto.seo.titulo, 160),
                descricao: texto(bruto.seo && bruto.seo.descricao, 320)
            },
            secoesExpandidas: bruto.secoesExpandidas === true || bruto.secoesExpandidas === 'sim',
            tema: {
                primaria: cor(bruto.tema && bruto.tema.primaria, '#2563eb'),
                fundo: cor(bruto.tema && bruto.tema.fundo, '#ffffff'),
                texto: cor(bruto.tema && bruto.tema.texto, '#1e293b'),
                fonte: fonteValida(bruto.tema && bruto.tema.fonte),
                largura: Math.min(1600, Math.max(640, parseInt(bruto.tema && bruto.tema.largura, 10) || 1080))
            },
            secoes: [],
            criadoEm: texto(bruto.criadoEm, 40) || agora(),
            atualizadoEm: agora()
        };
        const usadosSecoes = new Set();
        if (Array.isArray(bruto.secoes)) {
            bruto.secoes.slice(0, LIMITES.secoes).forEach(function (s) {
                const ns = normalizarSecao(s, usadosSecoes);
                if (ns) pg.secoes.push(ns);
            });
        }
        pg.menuSecoes = normalizarMenuSecoes(bruto.menuSecoes, pg);
        return pg;
    }

    function normalizarProjeto(bruto) {
        if (!bruto || typeof bruto !== 'object') return null;
        let lista = Array.isArray(bruto.paginas) ? bruto.paginas : null;
        if (!lista && bruto.estado && Array.isArray(bruto.estado.paginas)) lista = bruto.estado.paginas;
        if (!lista || !lista.length) return null;
        const usadosPaginas = new Set();
        const paginas = [];
        lista.slice(0, LIMITES.paginas).forEach(function (p) {
            const np = normalizarPagina(p, usadosPaginas);
            if (np) paginas.push(np);
        });
        if (!paginas.length) return null;
        // O JSON exportado guarda o estado dentro de "estado"; o localStorage
        // guarda no topo. Ler os dois formatos evita perder a página atual na
        // importação de um projeto exportado.
        const origemAtual = (bruto.estado && typeof bruto.estado === 'object') ? bruto.estado : bruto;
        const atualId = origemAtual.atualId;
        const atual = paginas.some(function (p) { return p.id === atualId; }) ? atualId : paginas[0].id;
        return { versao: VERSAO, atualId: atual, paginas: paginas, menu: normalizarMenu(origemAtual.menu, paginas) };
    }


    function paginaAtual() {
        if (!estado) return null;
        return estado.paginas.find(function (p) { return p.id === estado.atualId; }) || estado.paginas[0] || null;
    }

    function secaoAtual() {
        const pg = paginaAtual();
        if (!pg) return null;
        if (selecao.tipo === 'secao') return pg.secoes.find(function (s) { return s.id === selecao.id; }) || null;
        if (selecao.tipo === 'bloco') {
            for (let i = 0; i < pg.secoes.length; i += 1) {
                if (pg.secoes[i].blocos.some(function (b) { return b.id === selecao.id; })) return pg.secoes[i];
            }
        }
        return null;
    }

    function blocoAtual() {
        const sec = secaoAtual();
        if (!sec || selecao.tipo !== 'bloco') return null;
        return sec.blocos.find(function (b) { return b.id === selecao.id; }) || null;
    }

    function acharBloco(id) {
        const pg = paginaAtual();
        if (!pg) return null;
        for (let i = 0; i < pg.secoes.length; i += 1) {
            const b = pg.secoes[i].blocos.find(function (x) { return x.id === id; });
            if (b) return b;
        }
        return null;
    }

    function acharSecaoDoBloco(id) {
        const pg = paginaAtual();
        if (!pg) return null;
        return pg.secoes.find(function (s) {
            return s.blocos.some(function (b) { return b.id === id; });
        }) || null;
    }

    function snapshot() { return JSON.stringify(estado); }

    const MAX_HISTORICO_BYTES = 24 * 1024 * 1024;

    function apararHistorico() {
        let total = 0;
        for (let i = historico.length - 1; i >= 0; i -= 1) {
            total += historico[i].length * 2;
            if (total > MAX_HISTORICO_BYTES && i > 0) {
                historico.splice(0, i);
                return;
            }
        }
    }

    function empurrarHistorico(json) {
        if (!json) return;
        if (historico[historico.length - 1] === json) return;
        historico.push(json);
        if (historico.length > MAX_HISTORICO) historico.shift();
        apararHistorico();
        refazerPilha = [];
        atualizarBotoesHist();
    }

    function flushEdicao() {
        if (antesEdicao === null) return;
        const atual = snapshot();
        if (atual !== antesEdicao) empurrarHistorico(antesEdicao);
        antesEdicao = null;
    }

    function pushHistorico() {
        flushEdicao();
        empurrarHistorico(snapshot());
    }

    function desfazer() {
        if (!historico.length) return;
        refazerPilha.push(snapshot());
        estado = JSON.parse(historico.pop());
        selecao = { tipo: 'pagina', id: null };
        marcarSujo();
        renderTudo();
    }

    function refazer() {
        if (!refazerPilha.length) return;
        historico.push(snapshot());
        estado = JSON.parse(refazerPilha.pop());
        selecao = { tipo: 'pagina', id: null };
        marcarSujo();
        renderTudo();
    }

    function atualizarBotoesHist() {
        if (refs.undo) refs.undo.disabled = historico.length === 0;
        if (refs.redo) refs.redo.disabled = refazerPilha.length === 0;
    }

    function atualizarStatus() {
        if (!refs.status) return;
        if (sujo) {
            refs.status.dataset.estado = 'sujo';
            refs.status.textContent = 'Alterações não salvas';
            return;
        }
        refs.status.dataset.estado = 'salvo';
        if (ultimoSalvoEm) {
            const h = String(ultimoSalvoEm.getHours()).padStart(2, '0');
            const m = String(ultimoSalvoEm.getMinutes()).padStart(2, '0');
            refs.status.textContent = 'Salvo às ' + h + ':' + m;
        } else {
            refs.status.textContent = 'Salvo';
        }
    }

    function atualizarIndicadorBuild() {
        if (!refs.build) return;
        let hash = 'dev';
        try { hash = document.documentElement.getAttribute('data-build') || 'dev'; } catch (erro) { hash = 'dev'; }
        const local = location.protocol === 'file:';
        const origem = hash === 'dev' ? 'dev' : (local ? 'local' : 'publicado');
        refs.build.dataset.origem = origem;
        refs.build.dataset.build = hash;
        refs.build.textContent = 'build ' + hash;
        refs.build.title = hash === 'dev'
            ? 'Build de desenvolvimento (app.html sem montar-single.ps1).'
            : (local
                ? 'Build ' + hash + ' aberto como arquivo local (file://).'
                : 'Build ' + hash + ' publicado em ' + location.hostname + '.');
    }

    function marcarSujo() {
        sujo = true;
        atualizarStatus();
        clearTimeout(timerAuto);
        timerAuto = setTimeout(function () { salvarLocal(true); }, 900);
    }

    function notificarErroSalvar(erro) {
        const quota = erro && (erro.name === 'QuotaExceededError' || erro.code === 22 || erro.code === 1014);
        if (refs.status) {
            refs.status.dataset.estado = 'erro';
            refs.status.textContent = quota ? 'Armazenamento cheio' : 'Falha ao salvar';
        }
        toast(quota
            ? 'O navegador ficou sem espaço. Exporte o projeto em JSON e remova imagens grandes antes de continuar.'
            : 'Não foi possível salvar neste navegador. Exporte o projeto em JSON para não perder o trabalho.', 'erro', 7000);
    }

    function salvarLocal(silencioso) {
        if (!estado) return false;
        const json = JSON.stringify(estado);
        try {
            const anterior = localStorage.getItem(LS_KEY);
            if (anterior && anterior !== json) localStorage.setItem(LS_BACKUP, anterior);
            localStorage.setItem(LS_KEY, json);
            sujo = false;
            ultimoSalvoEm = new Date();
            atualizarStatus();
            atualizarBackup();
            if (!silencioso) toast('Projeto salvo neste navegador.', 'ok');
            return true;
        } catch (erro) {
            // Sem espaço: tenta preservar pelo menos o estado atual, abrindo mão do backup.
            const quota = erro && (erro.name === 'QuotaExceededError' || erro.code === 22 || erro.code === 1014);
            if (quota) {
                try {
                    localStorage.removeItem(LS_BACKUP);
                    localStorage.setItem(LS_KEY, json);
                    sujo = false;
                    ultimoSalvoEm = new Date();
                    atualizarStatus();
                    atualizarBackup();
                    toast('Projeto salvo, mas sem cópia anterior: o navegador está sem espaço. Exporte o projeto em JSON e remova imagens grandes.', 'aviso', 7000);
                    return true;
                } catch (erro2) {
                    notificarErroSalvar(erro2);
                    return false;
                }
            }
            notificarErroSalvar(erro);
            return false;
        }
    }

    function carregarProjeto() {
        let bruto = null;
        try { bruto = localStorage.getItem(LS_KEY); } catch (erro) { bruto = null; }
        if (!bruto) { estado = estadoInicial(); ultimoSalvoEm = new Date(); return; }
        try {
            const valido = normalizarProjeto(JSON.parse(bruto));
            if (!valido) throw new Error('Formato inválido');
            estado = valido;
            ultimoSalvoEm = new Date();
        } catch (erro) {
            try { localStorage.setItem(LS_KEY + '_corrompido_' + Date.now(), bruto); } catch (e) { /* sem espaço */ }
            estado = estadoInicial();
            ultimoSalvoEm = new Date();
            setTimeout(function () {
                toast('O projeto salvo estava corrompido. Uma cópia foi preservada e um novo projeto foi aberto.', 'erro', 7000);
            }, 500);
        }
    }

    function atualizarBackup() {
        if (!refs.btnBackup) return;
        let tem = false;
        try { tem = !!localStorage.getItem(LS_BACKUP); } catch (erro) { tem = false; }
        refs.btnBackup.disabled = !tem;
        refs.btnBackup.title = tem ? 'Restaurar a versão anterior do projeto' : 'Nenhuma versão anterior disponível';
    }

    function restaurarBackup() {
        let bruto = null;
        try { bruto = localStorage.getItem(LS_BACKUP); } catch (erro) { bruto = null; }
        if (!bruto) { toast('Não há versão anterior salva.', 'aviso'); return; }
        let valido = null;
        try { valido = normalizarProjeto(JSON.parse(bruto)); } catch (erro) { valido = null; }
        if (!valido) { toast('A versão anterior está inválida e não pode ser restaurada.', 'erro'); return; }
        abrirModal({
            titulo: 'Restaurar versão anterior?',
            texto: 'O projeto atual será substituído pela última versão guardada antes do salvamento mais recente. Você ainda poderá desfazer.',
            ok: 'Restaurar', perigo: true
        }).then(function (ok) {
            if (!ok) return;
            pushHistorico();
            estado = valido;
            selecao = { tipo: 'pagina', id: null };
            marcarSujo();
            salvarLocal(true);
            renderTudo();
            toast('Versão anterior restaurada.', 'ok');
        });
    }

    function toast(mensagem, tipo, duracao) {
        if (!refs.toasts) return;
        const el = document.createElement('div');
        el.className = 'apb-toast';
        el.dataset.tipo = tipo || 'ok';
        el.setAttribute('role', 'status');
        el.textContent = mensagem;
        refs.toasts.appendChild(el);
        setTimeout(function () {
            el.style.opacity = '0';
            el.style.transition = 'opacity .2s';
            setTimeout(function () { el.remove(); }, 220);
        }, duracao || 3800);
    }

    function abrirModal(opcoes) {
        const cfg = opcoes || {};
        if (!refs.modal) return Promise.resolve(null);
        return new Promise(function (resolve) {
            modalResolver = resolve;
            refs.modalTitle.textContent = cfg.titulo || 'Confirmar';
            refs.modalText.textContent = cfg.texto || '';
            const temCampo1 = !!cfg.input;
            const temCampo2 = !!cfg.input2;
            refs.modalField1.hidden = !temCampo1;
            refs.modalField2.hidden = !temCampo2;
            refs.modalLabel1.textContent = cfg.rotulo1 || '';
            refs.modalLabel2.textContent = cfg.rotulo2 || '';
            refs.modalLabel1.hidden = !cfg.rotulo1;
            refs.modalLabel2.hidden = !cfg.rotulo2;
            refs.modalInput.value = cfg.valor || '';
            refs.modalInput2.value = cfg.valor2 || '';
            refs.modalInput.type = cfg.tipoInput || 'text';
            refs.modalInput2.type = cfg.tipoInput2 || 'text';
            refs.modalInput.setAttribute('aria-label', cfg.rotulo1 || cfg.titulo || 'Valor');
            refs.modalInput2.setAttribute('aria-label', cfg.rotulo2 || cfg.titulo || 'Valor');
            refs.modalOk.textContent = cfg.ok || 'Confirmar';
            refs.modalOk.className = 'apb-btn ' + (cfg.perigo ? 'apb-btn--danger' : 'apb-btn--primary');
            refs.modalCancel.textContent = cfg.cancelar || 'Cancelar';
            refs.modalCancel.hidden = !!cfg.ocultarCancelar;
            refs.modal.classList.add('apb-aberto');
            setTimeout(function () {
                if (temCampo1) {
                    refs.modalInput.focus();
                    refs.modalInput.select();
                } else if (temCampo2) {
                    refs.modalInput2.focus();
                    refs.modalInput2.select();
                } else {
                    refs.modalOk.focus();
                }
            }, 30);
        });
    }

    function valorDoModal() {
        const temCampo1 = refs.modalField1 && !refs.modalField1.hidden;
        const temCampo2 = refs.modalField2 && !refs.modalField2.hidden;
        if (!temCampo1 && !temCampo2) return true;
        if (temCampo1 && temCampo2) {
            return { valor: refs.modalInput.value.trim(), valor2: refs.modalInput2.value.trim() };
        }
        if (temCampo1) return refs.modalInput.value.trim();
        return { valor: '', valor2: refs.modalInput2.value.trim() };
    }

    function fecharModal(valor) {
        if (!refs.modal) return;
        refs.modal.classList.remove('apb-aberto');
        const resolver = modalResolver;
        modalResolver = null;
        if (resolver) resolver(valor);
    }

    function confirmar(titulo, texto, ok, perigo) {
        return abrirModal({ titulo: titulo, texto: texto, ok: ok || 'Confirmar', perigo: !!perigo });
    }

    function prompt(titulo, texto, valor, ok) {
        return abrirModal({ titulo: titulo, texto: texto, valor: valor || '', input: true, ok: ok || 'Criar' });
    }

    function abrirLightbox(src, alt) {
        if (!refs.lightbox || !refs.lightboxImg || !src) return;
        refs.lightboxImg.src = src;
        refs.lightboxImg.alt = alt || '';
        refs.lightbox.classList.add('apb-aberto');
        if (refs.lightboxFechar) refs.lightboxFechar.focus({ preventScroll: true });
    }

    function fecharLightbox() {
        if (!refs.lightbox) return;
        refs.lightbox.classList.remove('apb-aberto');
        if (refs.lightboxImg) {
            refs.lightboxImg.src = '';
            refs.lightboxImg.alt = '';
        }
    }


    function montarUI() {
        const html = `
<div id="apbRoot" aria-hidden="true">
  <div class="apb-shell">
    <header class="apb-topbar">
      <div class="apb-brand">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M3 9h18"></path><path d="M9 21V9"></path></svg>
        <span>Construtor<small>Editor visual de páginas</small></span>
      </div>
      <span class="apb-build" id="apbBuild" data-origem="dev" title="Versão do build do construtor">build dev</span>
      <button class="apb-btn apb-btn--ghost apb-mobile-only" id="apbToggleLeft" type="button" aria-label="Mostrar páginas e seções">☰</button>
      <div class="apb-page-switcher">
        <select id="apbPageSelect" aria-label="Página em edição"></select>
        <button class="apb-icon-btn" id="apbNewPageTop" type="button" title="Nova página" aria-label="Nova página">+</button>
      </div>
      <div class="apb-top-actions">
        <span class="apb-status" id="apbStatus" data-estado="salvo" aria-live="polite">Salvo</span>
        <button class="apb-icon-btn" id="apbUndo" type="button" title="Desfazer (Ctrl+Z)" aria-label="Desfazer" disabled>↶</button>
        <button class="apb-icon-btn" id="apbRedo" type="button" title="Refazer (Ctrl+Y)" aria-label="Refazer" disabled>↷</button>
        <button class="apb-btn apb-btn--ghost" id="apbHelp" type="button" title="Ajuda" aria-label="Ajuda">?</button>
        <button class="apb-btn apb-btn--ghost" id="apbPreview" type="button" title="Ver a página sem controles de edição">Prévia</button>
        <div class="apb-menu-wrap">
          <button class="apb-btn apb-btn--primary" id="apbExportBtn" type="button" aria-haspopup="true" aria-expanded="false">Exportar</button>
          <div class="apb-menu" id="apbExportMenu" role="menu">
            <button type="button" data-apb-export="pagina" role="menuitem"><strong>Página atual (HTML)</strong><small>Arquivo único, seguro e pronto para publicar.</small></button>
            <button type="button" data-apb-export="site" role="menuitem"><strong>Site completo (ZIP)</strong><small>Todas as páginas em HTML e o projeto em JSON.</small></button>
            <hr>
            <button type="button" data-apb-export="json" role="menuitem"><strong>Projeto (JSON)</strong><small>Backup editável de todas as páginas.</small></button>
            <button type="button" data-apb-export="importar" role="menuitem"><strong>Importar projeto (JSON)</strong><small>Abrir um backup salvo anteriormente.</small></button>
          </div>
        </div>
        <button class="apb-icon-btn apb-mobile-only" id="apbToggleRight" type="button" title="Mostrar propriedades" aria-label="Mostrar propriedades">⚙</button>
        <button class="apb-btn apb-btn--ghost" id="apbClose" type="button" title="Fechar o construtor">Fechar</button>
      </div>
    </header>
    <div class="apb-body">
      <aside class="apb-left" aria-label="Páginas e seções">
        <div class="apb-panel-head"><span>Páginas</span><button class="apb-btn apb-btn--sm" id="apbNewPage" type="button">+ Nova</button></div>
        <ul class="apb-list" id="apbPagesList"></ul>
        <div class="apb-panel-head"><span>Seções</span><button class="apb-btn apb-btn--sm" id="apbAddSection" type="button">+ Seção</button></div>
        <ul class="apb-list" id="apbSectionsList"></ul>
        <div class="apb-panel-foot">
          <button class="apb-btn apb-btn--sm" id="apbBackup" type="button" disabled>Restaurar versão anterior</button>
          <button class="apb-btn apb-btn--sm apb-btn--danger" id="apbNovoProjeto" type="button">Novo projeto</button>
          <p>Salvo automaticamente neste navegador. Para guardar fora dele, use <strong>Exportar → Projeto (JSON)</strong>.</p>
        </div>
      </aside>
      <main class="apb-canvas-wrap" id="apbCanvasWrap">
        <div class="apb-insertbar" role="toolbar" aria-label="Inserir blocos">
          <span class="apb-insert-label">Inserir</span>
          <button class="apb-btn" type="button" data-apb-add="texto">Texto</button>
          <button class="apb-btn" type="button" data-apb-add="titulo">Título</button>
          <button class="apb-btn" type="button" data-apb-add="imagem">Imagem</button>
          <button class="apb-btn" type="button" data-apb-add="video">Vídeo</button>
          <button class="apb-btn" type="button" data-apb-add="etapas">Etapas</button>
          <button class="apb-btn" type="button" data-apb-add="atores">Atores</button>
          <button class="apb-btn" type="button" data-apb-add="link">Link</button>
          <button class="apb-btn" type="button" data-apb-add="lista">Lista</button>
          <button class="apb-btn" type="button" data-apb-add="citacao">Citação</button>
          <button class="apb-btn" type="button" data-apb-add="divisor">Divisor</button>
          <button class="apb-btn" type="button" data-apb-add="espacador">Espaço</button>
          <span class="apb-insert-spacer"></span>
          <button class="apb-btn apb-btn--primary" type="button" data-apb-add-secao="conteudo">+ Seção</button>
        </div>
        <div class="apb-preview-bar">
          <span>Prévia exata do HTML exportado.</span>
          <label class="apb-preview-controle">Largura
            <select id="apbPreviewLargura" aria-label="Largura da prévia">
              <option value="configurada">Configurada no tema</option>
              <option value="cheia">Janela inteira</option>
              <option value="390">390 px · celular</option>
              <option value="768">768 px · tablet</option>
              <option value="1024">1024 px · desktop</option>
            </select>
          </label>
          <button class="apb-btn apb-btn--sm" id="apbPreviewExpandir" type="button">Expandir tudo</button>
          <span class="apb-insert-spacer"></span>
          <button class="apb-btn apb-btn--sm" id="apbSairPrevia" type="button">Voltar a editar</button>
        </div>
        <div class="apb-preview-stage" id="apbPreviewStage">
          <iframe class="apb-preview-frame" id="apbPreviewFrame" title="Prévia exata da página exportada"></iframe>
        </div>
        <div class="apb-canvas" id="apbCanvas"></div>
      </main>
      <aside class="apb-right" aria-label="Propriedades"><div class="apb-insp" id="apbInspector"></div></aside>
    </div>
    <div class="apb-fmtbar" id="apbFmtbar" role="toolbar" aria-label="Formatação de texto">
      <button type="button" data-cmd="bold" title="Negrito (Ctrl+B)">B</button>
      <button type="button" data-cmd="italic" title="Itálico (Ctrl+I)"><em>I</em></button>
      <button type="button" data-cmd="underline" title="Sublinhado (Ctrl+U)"><u>U</u></button>
      <button type="button" data-cmd="strikeThrough" title="Tachado">S</button>
      <span class="apb-fmt-sep"></span>
      <select class="apb-fmt-select" data-fmt-fonte title="Fonte do texto" aria-label="Fonte do texto">
        <option value="">Fonte do tema</option>
        ${Object.keys(FONTES).map(function (nome) {
            return '<option value="' + esc(nome) + '" style="font-family:' + esc(FONTES[nome].stack) + '">' + esc(nome) + '</option>';
        }).join('')}
      </select>
      <label class="apb-fmt-cor" title="Cor do texto ou do link">
        <span aria-hidden="true">A</span>
        <input type="color" data-fmt-cor value="#2563eb" aria-label="Cor do texto ou do link">
      </label>
      <span class="apb-fmt-sep"></span>
      <button type="button" data-cmd="h2" title="Título grande">H2</button>
      <button type="button" data-cmd="h3" title="Título médio">H3</button>
      <button type="button" data-cmd="p" title="Parágrafo">¶</button>
      <span class="apb-fmt-sep"></span>
      <button type="button" data-cmd="insertUnorderedList" title="Lista com marcadores">•</button>
      <button type="button" data-cmd="insertOrderedList" title="Lista numerada">1.</button>
      <button type="button" data-cmd="createLink" title="Inserir link">🔗</button>
      <button type="button" data-cmd="createBotao" title="Inserir botão com link">Botão</button>
      <button type="button" data-cmd="botaoAparencia" title="Editar fundo, formato, tamanho e cores do botão" hidden>Aparência</button>
      <button type="button" data-cmd="unlink" title="Remover link">⛓</button>
      <button type="button" data-cmd="removeFormat" title="Limpar formatação">⌫</button>
    </div>
    <input type="file" id="apbImgInput" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
    <input type="file" id="apbSecImgInput" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
    <input type="file" id="apbJsonInput" accept="application/json,.json" hidden>
    <div class="apb-modal" id="apbModal" role="dialog" aria-modal="true" aria-labelledby="apbModalTitle">
      <div class="apb-modal-card">
        <h3 id="apbModalTitle"></h3>
        <p id="apbModalText"></p>
        <label class="apb-modal-field" id="apbModalField1" hidden>
          <span class="apb-modal-label" id="apbModalLabel1"></span>
          <input class="apb-input" id="apbModalInput" type="text">
        </label>
        <label class="apb-modal-field" id="apbModalField2" hidden>
          <span class="apb-modal-label" id="apbModalLabel2"></span>
          <input class="apb-input" id="apbModalInput2" type="text">
        </label>
        <div class="apb-modal-actions">
          <button class="apb-btn" id="apbModalCancel" type="button">Cancelar</button>
          <button class="apb-btn apb-btn--primary" id="apbModalOk" type="button">Confirmar</button>
        </div>
      </div>
    </div>
    <div class="apb-modal" id="apbBtnModal" role="dialog" aria-modal="true" aria-labelledby="apbBtnModalTitle">
      <div class="apb-modal-card apb-modal-card--wide">
        <h3 id="apbBtnModalTitle">Aparência do botão</h3>
        <p>Escolha o fundo, o formato, o tamanho e a cor do texto. O botão continua funcionando como link normalmente.</p>
        <div class="apb-btn-aparencia-preview" aria-hidden="true"><a id="apbBtnPreview" href="#">Texto do botão</a></div>
        <label class="apb-check-inline" for="apbBtnUsarTema">
          <input type="checkbox" id="apbBtnUsarTema">
          <span>Usar o padrão do tema</span>
        </label>
        <div class="apb-btn-aparencia-grid">
          <label class="apb-modal-field" for="apbBtnFundo">
            <span class="apb-modal-label">Cor de fundo</span>
            <input class="apb-input" id="apbBtnFundo" type="color">
          </label>
          <label class="apb-modal-field" for="apbBtnTextoCor">
            <span class="apb-modal-label">Cor do texto</span>
            <input class="apb-input" id="apbBtnTextoCor" type="color">
          </label>
          <label class="apb-modal-field" for="apbBtnFormato">
            <span class="apb-modal-label">Formato</span>
            <select class="apb-input" id="apbBtnFormato">
              <option value="quadrado">Quadrado</option>
              <option value="arredondado">Arredondado</option>
              <option value="pilula">Pílula</option>
            </select>
          </label>
          <label class="apb-modal-field" for="apbBtnTamanho">
            <span class="apb-modal-label">Tamanho</span>
            <select class="apb-input" id="apbBtnTamanho">
              <option value="pequeno">Pequeno</option>
              <option value="medio">Médio</option>
              <option value="grande">Grande</option>
            </select>
          </label>
        </div>
        <p class="apb-hint apb-btn-aparencia-dica">Com “Usar o padrão do tema” marcado, o botão mantém o contraste automático em hero e seções de fundo escuro.</p>
        <div class="apb-modal-actions">
          <button class="apb-btn" id="apbBtnCancel" type="button">Cancelar</button>
          <button class="apb-btn apb-btn--primary" id="apbBtnOk" type="button">Aplicar</button>
        </div>
      </div>
    </div>
    <div class="apb-lightbox" id="apbLightbox" role="dialog" aria-modal="true" aria-label="Imagem ampliada">
      <button class="apb-lightbox-fechar" id="apbLightboxFechar" type="button" aria-label="Fechar imagem ampliada">×</button>
      <img id="apbLightboxImg" src="" alt="">
    </div>
    <div class="apb-toasts" id="apbToasts" aria-live="polite"></div>
  </div>
</div>`;
        document.body.insertAdjacentHTML('beforeend', html);
        refs = {
            root: document.getElementById('apbRoot'),
            pageSelect: document.getElementById('apbPageSelect'),
            pagesList: document.getElementById('apbPagesList'),
            sectionsList: document.getElementById('apbSectionsList'),
            status: document.getElementById('apbStatus'),
            build: document.getElementById('apbBuild'),
            undo: document.getElementById('apbUndo'),
            redo: document.getElementById('apbRedo'),
            canvasWrap: document.getElementById('apbCanvasWrap'),
            canvas: document.getElementById('apbCanvas'),
            previewLargura: document.getElementById('apbPreviewLargura'),
            previewExpandir: document.getElementById('apbPreviewExpandir'),
            previewStage: document.getElementById('apbPreviewStage'),
            previewFrame: document.getElementById('apbPreviewFrame'),
            inspector: document.getElementById('apbInspector'),
            fmtbar: document.getElementById('apbFmtbar'),
            exportMenu: document.getElementById('apbExportMenu'),
            exportBtn: document.getElementById('apbExportBtn'),
            imgInput: document.getElementById('apbImgInput'),
            secImgInput: document.getElementById('apbSecImgInput'),
            jsonInput: document.getElementById('apbJsonInput'),
            modal: document.getElementById('apbModal'),
            modalTitle: document.getElementById('apbModalTitle'),
            modalText: document.getElementById('apbModalText'),
            modalField1: document.getElementById('apbModalField1'),
            modalLabel1: document.getElementById('apbModalLabel1'),
            modalInput: document.getElementById('apbModalInput'),
            modalField2: document.getElementById('apbModalField2'),
            modalLabel2: document.getElementById('apbModalLabel2'),
            modalInput2: document.getElementById('apbModalInput2'),
            modalOk: document.getElementById('apbModalOk'),
            modalCancel: document.getElementById('apbModalCancel'),
            btnModal: document.getElementById('apbBtnModal'),
            btnUsarTema: document.getElementById('apbBtnUsarTema'),
            btnFundo: document.getElementById('apbBtnFundo'),
            btnTextoCor: document.getElementById('apbBtnTextoCor'),
            btnFormato: document.getElementById('apbBtnFormato'),
            btnTamanho: document.getElementById('apbBtnTamanho'),
            btnPreview: document.getElementById('apbBtnPreview'),
            btnOk: document.getElementById('apbBtnOk'),
            btnCancel: document.getElementById('apbBtnCancel'),
            lightbox: document.getElementById('apbLightbox'),
            lightboxFechar: document.getElementById('apbLightboxFechar'),
            lightboxImg: document.getElementById('apbLightboxImg'),
            toasts: document.getElementById('apbToasts'),
            btnBackup: document.getElementById('apbBackup')
        };
    }

    function injetarBotaoNav() {
        const acoes = document.querySelector('.nav-actions');
        if (!acoes || document.getElementById('apbAbrirBtn')) return;
        const btn = document.createElement('button');
        btn.id = 'apbAbrirBtn';
        btn.type = 'button';
        btn.className = 'btn-custom btn-custom-outline apb-nav-btn';
        btn.textContent = 'Construtor';
        btn.title = 'Abrir o construtor de páginas';
        btn.setAttribute('aria-label', 'Abrir o construtor de páginas');
        btn.addEventListener('click', abrir);
        acoes.insertBefore(btn, acoes.firstChild);
    }

    function abrir() {
        if (!refs.root) return;
        if (aberto) return;
        aberto = true;
        previa = false;
        refs.root.classList.add('apb-open');
        refs.root.classList.remove('apb-preview', 'apb-previa-cheia');
        limparPreviewFrame();
        refs.root.setAttribute('aria-hidden', 'false');
        document.body.classList.add('apb-lock');
        atualizarBackup();
        renderTudo();
        setTimeout(function () {
            const fechar = document.getElementById('apbClose');
            if (fechar) fechar.focus({ preventScroll: true });
        }, 60);
    }

    function fechar() {
        if (!refs.root || !aberto) return;
        if (previa) sairDaPrevia();
        flushEdicao();
        flushInsp();
        if (sujo) salvarLocal(true);
        aberto = false;
        esconderMenuExport();
        esconderFmtbar();
        fecharModal(null);
        fecharAparenciaBotao();
        fecharLightbox();
        refs.root.classList.remove('apb-open', 'apb-show-left', 'apb-show-right');
        refs.root.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('apb-lock');
    }

    function paginaDaPrevia() {
        return paginaPorId(previaPaginaId) || paginaAtual();
    }

    function docDaPrevia() {
        const frame = refs.previewFrame;
        if (!frame) return null;
        try { return frame.contentDocument || null; } catch (erro) { return null; }
    }

    function rolarPreviaParaHash(hash) {
        if (!hash || hash === '#') return;
        const doc = docDaPrevia();
        if (!doc) return;
        let id = '';
        try { id = decodeURIComponent(hash.slice(1)); } catch (erro) { id = hash.slice(1); }
        const alvo = id ? doc.getElementById(id) : null;
        if (!alvo) return;
        try {
            if (typeof alvo.scrollIntoView === 'function') alvo.scrollIntoView();
            else if (doc.defaultView) doc.defaultView.scrollTo(0, alvo.offsetTop || 0);
        } catch (erro) { /* ignore */ }
    }

    // Compara o href do link com os nomes de arquivo do site sem depender de
    // "./", "/", query, hash, codificação ou caixa — o arquivo publicado usa
    // apenas "slug.html", mas urlSegura() só aceita caminhos com "./".
    function normalizarHrefPrevia(valor) {
        let v = String(valor == null ? '' : valor).trim();
        if (!v || v.charAt(0) === '#') return null;
        if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
        let hash = '';
        const iHash = v.indexOf('#');
        if (iHash >= 0) {
            hash = v.slice(iHash);
            v = v.slice(0, iHash);
        }
        const iQuery = v.indexOf('?');
        if (iQuery >= 0) v = v.slice(0, iQuery);
        v = v.replace(/\\/g, '/').trim();
        try { v = decodeURIComponent(v); } catch (erro) { /* mantém como está */ }
        while (/^\.\//.test(v) || v.charAt(0) === '/') {
            v = /^\.\//.test(v) ? v.slice(2) : v.slice(1);
        }
        if (!v || v.indexOf('/') >= 0) return null;
        return { arquivo: v.toLowerCase(), hash: hash };
    }

    function limparPreviewFrame() {
        previaPaginaId = null;
        previaUltimoHtml = '';
        previaHashPendente = '';
        if (refs.root) refs.root.classList.remove('apb-previa-cheia');
        if (refs.previewFrame) refs.previewFrame.removeAttribute('srcdoc');
    }

    function aplicarLarguraPrevia() {
        if (!refs.previewStage) return;
        let largura;
        if (previaLargura === 'cheia') {
            largura = '100%';
        } else if (previaLargura === 'configurada') {
            const pg = paginaDaPrevia();
            const valor = pg && pg.tema ? parseInt(pg.tema.largura, 10) : 1080;
            largura = Math.min(1600, Math.max(320, valor || 1080)) + 'px';
        } else {
            largura = parseInt(previaLargura, 10) + 'px';
        }
        refs.previewStage.style.width = largura;
        refs.root.classList.toggle('apb-previa-cheia', previaLargura === 'cheia');
    }

    function atualizarBotaoExpandirPrevia() {
        if (!refs.previewExpandir) return;
        refs.previewExpandir.textContent = previaExpandida ? 'Recolher tudo' : 'Expandir tudo';
    }

    function renderPreviewFrame() {
        const frame = refs.previewFrame;
        if (!frame || !previa || !aberto) return false;
        const pg = paginaDaPrevia();
        if (!pg) return false;
        aplicarLarguraPrevia();
        const html = htmlDaPagina(pg, arquivosDoSite());
        let recarregou = false;
        if (html !== previaUltimoHtml) {
            previaUltimoHtml = html;
            frame.srcdoc = html;
            recarregou = true;
        }
        atualizarBotaoExpandirPrevia();
        return recarregou;
    }

    function alternarExpandirPrevia() {
        previaExpandida = !previaExpandida;
        const doc = docDaPrevia();
        if (doc) {
            Array.prototype.forEach.call(doc.querySelectorAll('details'), function (detalhe) {
                detalhe.open = previaExpandida;
            });
        }
        atualizarBotaoExpandirPrevia();
    }

    function devolverFocoPrevia() {
        if (!aberto) return;
        const btn = document.getElementById('apbPreview');
        if (btn) btn.focus({ preventScroll: true });
    }

    function instalarPontePrevia() {
        const frame = refs.previewFrame;
        if (!frame || !previa || !aberto) return;
        const doc = docDaPrevia();
        if (!doc || documentosPontePrevia.has(doc)) return;
        documentosPontePrevia.add(doc);

        const mapa = arquivosDoSite();
        const porArquivo = {};
        Object.keys(mapa).forEach(function (id) {
            porArquivo[String(mapa[id]).toLowerCase()] = id;
        });
        // O ZIP sempre grava index.html como cópia da primeira página.
        const primeira = estado && estado.paginas && estado.paginas[0];
        if (primeira && !porArquivo['index.html']) porArquivo['index.html'] = primeira.id;
        Array.prototype.forEach.call(doc.querySelectorAll('a[href]'), function (link) {
            const href = String(link.getAttribute('href') || '').trim();
            if (!href || href.charAt(0) === '#') return;
            const alvo = normalizarHrefPrevia(href);
            const paginaId = alvo ? porArquivo[alvo.arquivo] : null;
            if (paginaId) {
                link.addEventListener('click', function (e) {
                    e.preventDefault();
                    const atual = paginaDaPrevia();
                    const mesma = !!(atual && atual.id === paginaId);
                    previaPaginaId = paginaId;
                    previaHashPendente = alvo.hash || '';
                    const recarregou = renderPreviewFrame();
                    if (!mesma || recarregou) return;
                    const destino = previaHashPendente;
                    previaHashPendente = '';
                    if (destino) {
                        rolarPreviaParaHash(destino);
                    } else {
                        try { if (doc.defaultView) doc.defaultView.scrollTo(0, 0); } catch (erro) { /* ignore */ }
                    }
                });
                return;
            }
            link.addEventListener('click', function (e) {
                e.preventDefault();
                try { window.open(link.href, '_blank', 'noopener'); } catch (erro) { /* ignore */ }
            });
        });

        doc.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                sairDaPrevia();
                devolverFocoPrevia();
            }
        });

        if (previaExpandida) {
            Array.prototype.forEach.call(doc.querySelectorAll('details'), function (detalhe) {
                detalhe.open = true;
            });
        }
        if (previaHashPendente) {
            const hash = previaHashPendente;
            previaHashPendente = '';
            rolarPreviaParaHash(hash);
        }
    }

    function alternarPrevia() {
        previa = !previa;
        refs.root.classList.toggle('apb-preview', previa);
        aplicarEditabilidade();
        esconderFmtbar();
        if (previa) {
            flushEdicao();
            flushInsp();
            previaPaginaId = paginaAtual() ? paginaAtual().id : null;
            previaLargura = refs.previewLargura ? refs.previewLargura.value : 'configurada';
            refs.canvasWrap.scrollTop = 0;
            renderPreviewFrame();
            if (refs.previewFrame) refs.previewFrame.focus({ preventScroll: true });
        } else {
            limparPreviewFrame();
        }
    }

    function sairDaPrevia() {
        if (!previa) return;
        previa = false;
        refs.root.classList.remove('apb-preview', 'apb-previa-cheia');
        aplicarEditabilidade();
        limparPreviewFrame();
    }

    function aplicarEditabilidade() {
        if (!refs.canvas) return;
        Array.prototype.forEach.call(refs.canvas.querySelectorAll('[data-apb-field], [data-apb-sec-field]'), function (el) {
            el.setAttribute('contenteditable', previa ? 'false' : 'true');
        });
    }


    function garantirSelecaoValida() {
        if (!estado) estado = estadoInicial();
        if (!Array.isArray(estado.paginas) || !estado.paginas.length) {
            const pg = criarPagina('Minha página');
            estado.paginas = [pg];
            estado.atualId = pg.id;
        }
        const pg = paginaAtual();
        if (!pg) estado.atualId = estado.paginas[0].id;
        if (selecao.tipo === 'bloco' && !acharBloco(selecao.id)) selecao = { tipo: 'pagina', id: null };
        if (selecao.tipo === 'secao' && !paginaAtual().secoes.some(function (s) { return s.id === selecao.id; })) {
            selecao = { tipo: 'pagina', id: null };
        }
    }

    function renderTudo() {
        if (!refs.root) return;
        const y = refs.canvasWrap ? refs.canvasWrap.scrollTop : 0;
        garantirSelecaoValida();
        renderPageSelect();
        renderPagesList();
        renderSectionsList();
        renderCanvas();
        if (previa) renderPreviewFrame();
        renderInspector();
        atualizarBotoesHist();
        atualizarStatus();
        atualizarBackup();
        if (refs.canvasWrap) refs.canvasWrap.scrollTop = y;
    }

    function renderPageSelect() {
        if (!refs.pageSelect) return;
        refs.pageSelect.innerHTML = estado.paginas.map(function (p) {
            return '<option value="' + esc(p.id) + '">' + esc(p.nome) + '</option>';
        }).join('');
        refs.pageSelect.value = estado.atualId;
    }

    function renderPagesList() {
        if (!refs.pagesList) return;
        const arquivos = arquivosDoSite();
        refs.pagesList.innerHTML = estado.paginas.map(function (p) {
            const ativo = p.id === estado.atualId ? ' apb-ativo' : '';
            return '<li class="apb-list-item' + ativo + '" data-apb-pagina="' + esc(p.id) + '" role="button" tabindex="0">' +
                '<div class="apb-li-main"><span class="apb-li-name">' + esc(p.nome) + '</span>' +
                '<span class="apb-li-sub">' + p.secoes.length + ' seção(ões) · ' + esc(arquivos[p.id] || (p.slug + '.html')) + '</span></div>' +
                '<div class="apb-li-actions">' +
                '<button class="apb-mini" type="button" data-apb-pagina-acao="dup" title="Duplicar página" aria-label="Duplicar página">⧉</button>' +
                '<button class="apb-mini" type="button" data-apb-pagina-acao="del" title="Excluir página" aria-label="Excluir página" data-perigo>×</button>' +
                '</div></li>';
        }).join('');
    }

    function renderSectionsList() {
        if (!refs.sectionsList) return;
        const pg = paginaAtual();
        if (!pg || !pg.secoes.length) {
            refs.sectionsList.innerHTML = '<li class="apb-vazio">Nenhuma seção ainda. Use “+ Seção”.</li>';
            return;
        }
        refs.sectionsList.innerHTML = pg.secoes.map(function (s, i) {
            const ativo = (selecao.tipo === 'secao' && selecao.id === s.id) ? ' apb-ativo' : '';
            const nome = s.titulo ? s.titulo : 'Seção ' + (i + 1);
            return '<li class="apb-list-item' + ativo + '" data-apb-secao-item="' + esc(s.id) + '" role="button" tabindex="0">' +
                '<div class="apb-li-main"><span class="apb-li-name">' + (i + 1) + '. ' + esc(nome) + '</span>' +
                '<span class="apb-li-sub">' + (PRESETS[s.preset] ? PRESETS[s.preset].nome : 'Seção') + ' · ' + s.blocos.length + ' bloco(s)</span></div>' +
                '<div class="apb-li-actions">' +
                '<button class="apb-mini" type="button" data-apb-secao-acao="up" title="Mover para cima" aria-label="Mover seção para cima">↑</button>' +
                '<button class="apb-mini" type="button" data-apb-secao-acao="down" title="Mover para baixo" aria-label="Mover seção para baixo">↓</button>' +
                '<button class="apb-mini" type="button" data-apb-secao-acao="dup" title="Duplicar seção" aria-label="Duplicar seção">⧉</button>' +
                '<button class="apb-mini" type="button" data-apb-secao-acao="del" title="Excluir seção" aria-label="Excluir seção" data-perigo>×</button>' +
                '</div></li>';
        }).join('');
    }

    function ferramentasSecao() {
        return '<div class="apb-sec-tools" role="toolbar" aria-label="Ações da seção">' +
            '<button class="apb-mini" type="button" data-apb-sec-action="up" title="Mover seção para cima">↑</button>' +
            '<button class="apb-mini" type="button" data-apb-sec-action="down" title="Mover seção para baixo">↓</button>' +
            '<button class="apb-mini" type="button" data-apb-sec-action="dup" title="Duplicar seção">⧉</button>' +
            '<button class="apb-mini" type="button" data-apb-sec-action="del" title="Excluir seção" data-perigo>×</button>' +
            '</div>';
    }

    function ferramentasBloco() {
        return '<div class="apb-block-tools" role="toolbar" aria-label="Ações do bloco">' +
            '<button class="apb-mini" type="button" data-apb-block-action="up" title="Mover bloco para cima">↑</button>' +
            '<button class="apb-mini" type="button" data-apb-block-action="down" title="Mover bloco para baixo">↓</button>' +
            '<button class="apb-mini" type="button" data-apb-block-action="dup" title="Duplicar bloco">⧉</button>' +
            '<button class="apb-mini" type="button" data-apb-block-action="del" title="Excluir bloco" data-perigo>×</button>' +
            '</div>';
    }

    function renderSecao(sec) {
        const el = document.createElement('section');
        el.className = 'apb-sec apb-sec--' + sec.preset;
        el.dataset.apbSec = sec.id;
        if (secaoAceitaFundoAvancado(sec)) {
            el.classList.add('apb-sec-titulo-' + classeAlinhamentoSecao(sec));
        }
        const estiloFundo = estiloFundoSecao(sec);
        if (estiloFundo) {
            Object.keys(estiloFundo).forEach(function (prop) { el.style[prop] = estiloFundo[prop]; });
            el.classList.add(fundoEscuroSecao(sec) ? 'apb-sec-fundo-escuro' : 'apb-sec-fundo-claro');
        }
        if (selecao.tipo === 'secao' && selecao.id === sec.id) el.classList.add('apb-selecionada');
        el.innerHTML = ferramentasSecao() +
            '<div class="apb-sec-head">' +
            '<h2 class="apb-sec-title" data-apb-sec-field="titulo" data-single-line="1" data-placeholder="Título da seção"></h2>' +
            '<p class="apb-sec-subtitle" data-apb-sec-field="subtitulo" data-single-line="1" data-placeholder="Subtítulo (opcional)"></p>' +
            '</div><div class="apb-blocks"></div>' +
            '<button class="apb-add-block" type="button" data-apb-add-block="texto">+ Adicionar bloco</button>';
        const titulo = el.querySelector('.apb-sec-title');
        const subtitulo = el.querySelector('.apb-sec-subtitle');
        titulo.textContent = sec.titulo;
        subtitulo.textContent = sec.subtitulo;
        const cont = el.querySelector('.apb-blocks');
        sec.blocos.forEach(function (b) { cont.appendChild(renderBloco(b)); });
        return el;
    }

    function renderBloco(b) {
        const el = document.createElement('div');
        el.className = 'apb-block apb-block--' + b.tipo;
        el.dataset.apbBlock = b.id;
        el.dataset.alinhamento = b.alinhamento || 'left';
        if (selecao.tipo === 'bloco' && selecao.id === b.id) el.classList.add('apb-selecionado');
        let conteudo = '';
        if (b.tipo === 'texto') {
            conteudo = '<div class="apb-rich" data-apb-field="html" data-placeholder="Escreva seu texto...">' + sanitizarHTML(b.html) + '</div>';
        } else if (b.tipo === 'lista') {
            conteudo = '<div class="apb-rich" data-apb-field="html" data-placeholder="Itens da lista...">' + sanitizarHTML(b.html || '<ul><li>Novo item</li></ul>') + '</div>';
        } else if (b.tipo === 'citacao') {
            const estiloCitacao = (b.fundoAtivo === true && b.fundo)
                ? ' style="background:' + esc(b.fundo) + ';color:' + (fundoEscuro(b.fundo) ? '#f8fafc' : '#1e293b') + '"'
                : '';
            conteudo = '<blockquote class="apb-rich" data-apb-field="html"' + estiloCitacao + '>' + sanitizarHTML(b.html) + '</blockquote>' +
                '<footer class="apb-rich" data-apb-field="autor" data-single-line="1" data-placeholder="Autor (opcional)" style="font-size:12px;opacity:.7;margin-top:6px;text-align:right">' + esc(b.autor || '') + '</footer>';
        } else if (b.tipo === 'titulo') {
            const nivel = ['h2', 'h3', 'h4'].indexOf(b.nivel) >= 0 ? b.nivel : 'h3';
            conteudo = '<' + nivel + ' data-apb-field="texto" data-single-line="1">' + esc(b.texto) + '</' + nivel + '>';
        } else if (b.tipo === 'imagem') {
            if (b.src) {
                const pequena = b.pequena === true;
                const ladoTexto = b.textoLadoAtivo === true;
                const ladoImagem = b.imgLadoAtivo === true;
                const lado = ladoTexto || ladoImagem;
                // Mesmo modelo da exportação: a largura vai na figura e a imagem preenche a coluna.
                const figuraAberta = '<figure' + (pequena ? ' class="apb-figura-pequena"' : '') + ' style="width:' + b.largura + '%">';
                const figura = figuraAberta + '<img src="' + esc(b.src) + '" alt="' + esc(b.alt) + '" loading="lazy" style="width:100%">' +
                    '<figcaption data-apb-field="legenda" data-single-line="1" data-placeholder="Legenda (opcional)">' + esc(b.legenda) + '</figcaption>' +
                    (pequena ? '<a class="apb-img-ampliar" href="#" data-apb-ampliar="' + esc(b.id) + '">Clique para ampliar a imagem</a>' : '') +
                    '</figure>';
                let colunaLado = '';
                if (ladoTexto) {
                    colunaLado = '<div class="apb-rich apb-img-texto-conteudo" data-apb-field="textoLado" data-placeholder="Escreva o texto ao lado da imagem...">' + sanitizarHTML(b.textoLado) + '</div>';
                } else if (ladoImagem) {
                    if (b.imgLadoSrc) {
                        const pequenaLado = b.imgLadoPequena === true;
                        const estreita = b.imgLadoLargura < 100;
                        colunaLado = '<figure class="apb-img-lado-figura' + (estreita ? ' apb-img-lado-pequena' : '') + '" style="width:' + b.imgLadoLargura + '%">' +
                            '<img src="' + esc(b.imgLadoSrc) + '" alt="' + esc(b.imgLadoAlt) + '" loading="lazy" style="width:100%">' +
                            '<figcaption data-apb-field="imgLadoLegenda" data-single-line="1" data-placeholder="Legenda (opcional)">' + esc(b.imgLadoLegenda) + '</figcaption>' +
                            ((pequenaLado || b.imgLadoAmpliavel) ? '<a class="apb-img-ampliar" href="#" data-apb-lado-ampliar="' + esc(b.id) + '">Clique para ampliar a imagem</a>' : '') +
                            '</figure>';
                    } else {
                        colunaLado = '<div class="apb-img-lado-vazio"><span>Sem segunda imagem.</span>' +
                            '<button class="apb-btn apb-btn--sm" type="button" data-apb-img-lado-escolher="1">Escolher imagem</button></div>';
                    }
                }
                conteudo = lado
                    ? '<div class="apb-img-texto">' + figura + '<div class="apb-img-lado">' + colunaLado + '</div></div>'
                    : figura;
            } else {
                conteudo = '<div class="apb-img-placeholder"><span>Nenhuma imagem selecionada.</span>' +
                    '<button class="apb-btn apb-btn--sm" type="button" data-apb-img-escolher="1">Escolher imagem</button></div>';
            }
        } else if (b.tipo === 'atores') {
            const itens = Array.isArray(b.itens) ? b.itens : [];
            if (!itens.length) {
                conteudo = '<div class="apb-atores-vazio">Nenhum ator ainda. Abra o painel e adicione os atores.</div>';
            } else {
                conteudo = '<div class="apb-atores">' + itens.map(function (item, indice) {
                    const estilo = estilosAtor(item);
                    return '<details class="apb-ator"' + (estilo ? ' style="' + esc(estilo) + '"' : '') + '>' +
                        atorSumarioHTML(item.titulo || 'Ator ' + (indice + 1), true, item, b.id) +
                        '<div class="apb-ator-corpo">' +
                        (item.descricao ? '<p class="apb-ator-desc">' + esc(item.descricao) + '</p>' : '') +
                        atorJornadaHTML(item, true, b.id) + linkAtorHTML(item, true) +
                        '</div></details>';
                }).join('') + '</div>';
            }
        } else if (b.tipo === 'etapas') {
            const itens = Array.isArray(b.itens) ? b.itens : [];
            if (!itens.length) {
                conteudo = '<div class="apb-etapas-vazio">Nenhuma etapa ainda. Abra o painel e adicione as etapas.</div>';
            } else {
                const estilos = estilosEtapas(b);
                const estiloOl = [estilos.bloco, estilos.lista].filter(Boolean).join(';');
                conteudo = '<ol class="apb-etapas' + (estilos.compacta ? ' apb-etapas--compactas' : '') + '"' +
                    (estiloOl ? ' style="' + esc(estiloOl) + '"' : '') + '>' + itens.map(function (item, indice) {
                    const titulo = '<strong class="apb-etapa-titulo">' + esc(item.titulo || 'Etapa ' + (indice + 1)) + '</strong>';
                    const descricao = item.descricao ? '<span class="apb-etapa-desc">' + esc(item.descricao) + '</span>' : '';
                    if (estilos.compacta) {
                        return '<li class="apb-etapa">' +
                            '<span class="apb-etapa-corpo">' + titulo + '</span>' +
                            descricao + linkEtapaHTML(item, true) +
                            '</li>';
                    }
                    return '<li class="apb-etapa">' +
                        '<span class="apb-etapa-num" aria-hidden="true">' + (indice + 1) + '</span>' +
                        titulo + descricao + linkEtapaHTML(item, true) +
                        '</li>';
                }).join('') + '</ol>';
            }
        } else if (b.tipo === 'video') {
            const info = videoEmbed(b.url);
            const largura = Math.min(100, Math.max(25, parseInt(b.largura, 10) || 100));
            conteudo = info
                ? '<div class="apb-video" style="width:' + largura + '%"><div class="apb-video-frame">' +
                    '<iframe src="' + esc(info.src) + '" title="Vídeo do ' + esc(info.servico) + '" loading="lazy" ' +
                    'referrerpolicy="strict-origin-when-cross-origin" ' +
                    'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>' +
                    '</div></div>'
                : '<div class="apb-video-vazio">Nenhum vídeo informado. Cole a URL de um vídeo do YouTube ou do Vimeo no painel.</div>';
        } else if (b.tipo === 'link') {
            const botao = b.estilo !== 'link';
            const classe = botao ? 'apb-link apb-link--botao apb-link--' + tamanhoBotaoLink(b.btnTamanho) : 'apb-link';
            const estilo = botao ? estiloBotaoLink(b) : '';
            const href = urlSegura(b.href) || '#';
            const alvo = b.novaAba ? ' target="_blank" rel="noopener noreferrer"' : '';
            const linkHTML = '<a class="' + classe + '"' + (estilo ? ' style="' + estilo + '"' : '') +
                ' href="' + esc(href) + '"' + alvo + ' data-apb-field="texto" data-single-line="1">' + esc(b.texto) + '</a>';
            if (b.textoLadoAtivo === true) {
                conteudo = '<div class="apb-link-lado">' + linkHTML +
                    '<div class="apb-rich apb-link-lado-texto" data-apb-field="textoLado" data-placeholder="Escreva o texto ao lado do botão...">' +
                    sanitizarHTML(b.textoLado) + '</div></div>';
            } else {
                conteudo = linkHTML;
            }
        } else if (b.tipo === 'divisor') {
            conteudo = '<hr>';
        } else if (b.tipo === 'espacador') {
            conteudo = '<div style="height:' + b.altura + 'px"></div>';
        }
        el.innerHTML = conteudo + ferramentasBloco();
        return el;
    }

    function estadoVazioHTML() {
        return '<div class="apb-empty">' +
            '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v16H4z"></path><path d="M4 9h16"></path><path d="M9 21V9"></path></svg>' +
            '<h3>Página vazia</h3>' +
            '<p>Comece adicionando uma seção. Você poderá incluir textos, imagens, listas, links e botões.</p>' +
            '<button class="apb-btn apb-btn--primary" type="button" data-apb-add-secao="conteudo">Adicionar primeira seção</button>' +
            '<button class="apb-btn" type="button" data-apb-add-secao="hero">Começar com um destaque</button>' +
            '</div>';
    }

    function menuPreviewHTML() {
        const itens = menuItensVisiveis();
        if (!itens.length) return null;
        const atual = paginaAtual();
        const header = document.createElement('header');
        header.className = 'apb-site-menu';
        let html = '';
        if (estado.menu && estado.menu.titulo) {
            html += '<span class="apb-site-brand">' + esc(estado.menu.titulo) + '</span>';
        }
        html += '<nav class="apb-site-nav" aria-label="Páginas do site">' +
            itens.map(function (item) {
                const p = paginaPorId(item.paginaId);
                if (!p) return '';
                const rotulo = item.texto || p.nome;
                const atualClasse = atual && p.id === atual.id ? ' apb-menu-link--atual' : '';
                return '<button type="button" class="apb-menu-link' + atualClasse + '" data-apb-menu-pagina="' + esc(p.id) + '">' + esc(rotulo) + '</button>';
            }).join('') +
            '</nav>';
        header.innerHTML = html;
        return header;
    }

    function menuSecoesPreviewHTML(pg) {
        const itens = menuSecoesVisiveis(pg);
        if (!itens.length) return null;
        const nav = document.createElement('nav');
        const classes = classesMenuSecoes(pg.menuSecoes && pg.menuSecoes.estilo);
        nav.className = 'apb-section-menu ' + classes.canvas;
        nav.style.cssText = estiloMenuSecoesCss(pg.menuSecoes && pg.menuSecoes.estilo);
        nav.setAttribute('aria-label', 'Seções da página');
        nav.innerHTML = '<div class="apb-section-menu-list">' + itens.map(function (item) {
            const sec = (pg.secoes || []).find(function (s) { return s.id === item.secaoId; });
            if (!sec) return '';
            const rotulo = item.texto || rotuloSecaoPadrao(pg, sec);
            return '<button type="button" class="apb-section-link" data-apb-ms-link="' + esc(sec.id) + '">' + esc(rotulo) + '</button>';
        }).join('') + '</div>';
        return nav;
    }

    function renderCanvas() {
        if (!refs.canvas) return;
        const pg = paginaAtual();
        const page = document.createElement('div');
        page.className = 'apb-page';
        page.dataset.pageId = pg.id;
        const menu = menuPreviewHTML();
        if (menu) page.appendChild(menu);
        const menuSecoes = menuSecoesPreviewHTML(pg);
        if (menuSecoes) page.appendChild(menuSecoes);
        const inner = document.createElement('div');
        inner.className = 'apb-page-inner';
        if (!pg.secoes.length) {
            inner.innerHTML = estadoVazioHTML();
        } else {
            pg.secoes.forEach(function (s) { inner.appendChild(renderSecao(s)); });
        }
        page.appendChild(inner);
        refs.canvas.innerHTML = '';
        refs.canvas.appendChild(page);
        aplicarTemaCanvas();
        aplicarEditabilidade();
    }

    function aplicarTemaCanvas() {
        const pg = paginaAtual();
        const page = refs.canvas ? refs.canvas.querySelector('.apb-page') : null;
        if (!pg || !page) return;
        page.style.setProperty('--page-primary', pg.tema.primaria);
        page.style.setProperty('--page-bg', pg.tema.fundo);
        page.style.setProperty('--page-fg', pg.tema.texto);
        page.style.setProperty('--page-soft', corRgba(pg.tema.primaria, 0.09));
        page.style.setProperty('--page-etapas-fg', fundoEscuro(pg.tema.primaria) ? '#ffffff' : '#0f172a');
        page.style.setProperty('--page-etapas-badge', fundoEscuro(pg.tema.primaria) ? 'rgba(255,255,255,.22)' : 'rgba(15,23,42,.14)');
        page.style.setProperty('--page-max', pg.tema.largura + 'px');
        page.style.fontFamily = FONTES[pg.tema.fonte].stack;
    }

    function atualizarSelecaoVisual() {
        if (!refs.canvas) return;
        Array.prototype.forEach.call(refs.canvas.querySelectorAll('.apb-sec'), function (s) {
            s.classList.toggle('apb-selecionada', selecao.tipo === 'secao' && s.dataset.apbSec === selecao.id);
        });
        Array.prototype.forEach.call(refs.canvas.querySelectorAll('.apb-block'), function (b) {
            b.classList.toggle('apb-selecionado', selecao.tipo === 'bloco' && b.dataset.apbBlock === selecao.id);
        });
    }

    function selecionar(tipo, id) {
        selecao = { tipo: tipo, id: tipo === 'pagina' ? null : id };
        atualizarSelecaoVisual();
        renderSectionsList();
        renderInspector();
    }

    function rolarParaSelecao() {
        requestAnimationFrame(function () {
            let alvo = null;
            if (selecao.tipo === 'bloco') alvo = refs.canvas.querySelector('[data-apb-block="' + selecao.id + '"]');
            else if (selecao.tipo === 'secao') alvo = refs.canvas.querySelector('[data-apb-sec="' + selecao.id + '"]');
            if (alvo && alvo.scrollIntoView) alvo.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
    }

    function atualizarTituloDaSecaoNaLista(id) {
        const pg = paginaAtual();
        const sec = pg ? pg.secoes.find(function (s) { return s.id === id; }) : null;
        if (!sec) return;
        const item = refs.sectionsList ? refs.sectionsList.querySelector('[data-apb-secao-item="' + id + '"] .apb-li-name') : null;
        if (item) {
            const i = pg.secoes.indexOf(sec);
            item.textContent = (i + 1) + '. ' + (sec.titulo || 'Seção ' + (i + 1));
        }
    }


    function campo(label, prop, valor, opcoes) {
        const opts = opcoes || {};
        const id = 'apb_f_' + prop.replace(/[^a-z0-9_]/gi, '');
        let controle = '';
        if (opts.tipo === 'textarea') {
            controle = '<textarea class="apb-textarea" id="' + id + '" data-apb-prop="' + prop + '" rows="' + (opts.rows || 3) + '" placeholder="' + esc(opts.placeholder || '') + '">' + esc(valor) + '</textarea>';
        } else if (opts.tipo === 'select') {
            controle = '<select class="apb-select" id="' + id + '" data-apb-prop="' + prop + '">' +
                (opts.opcoes || []).map(function (o) {
                    return '<option value="' + esc(o.v) + '"' + (o.v === valor ? ' selected' : '') + '>' + esc(o.l) + '</option>';
                }).join('') + '</select>';
        } else if (opts.tipo === 'checkbox') {
            return '<label class="apb-check"><input type="checkbox" data-apb-prop="' + prop + '"' + (valor ? ' checked' : '') + '> ' + esc(label) + '</label>';
        } else if (opts.tipo === 'range') {
            controle = '<div class="apb-range-row"><input type="range" id="' + id + '" data-apb-prop="' + prop + '" min="' + (opts.min || 0) + '" max="' + (opts.max || 100) + '" step="' + (opts.step || 1) + '" value="' + esc(valor) + '">' +
                '<output id="' + id + '_out">' + esc(valor) + (opts.sufixo || '') + '</output></div>';
        } else if (opts.tipo === 'color') {
            const swatches = (opts.cores || CORES_RAPIDAS).map(function (c) {
                return '<button class="apb-swatch" type="button" data-apb-swatch="' + esc(c) + '" data-apb-swatch-prop="' + prop + '" style="background:' + esc(c) + '" title="' + esc(c) + '" aria-label="Usar a cor ' + esc(c) + '"></button>';
            }).join('');
            controle = '<input class="apb-input" type="color" id="' + id + '" data-apb-prop="' + prop + '" value="' + esc(valor) + '">' +
                (opts.semCores ? '' : '<div class="apb-swatches">' + swatches + '</div>');
        } else {
            controle = '<input class="apb-input" id="' + id + '" type="' + (opts.tipo || 'text') + '" data-apb-prop="' + prop + '" value="' + esc(valor) + '" placeholder="' + esc(opts.placeholder || '') + '">';
        }
        return '<div class="apb-field"><label for="' + id + '">' + esc(label) + '</label>' + controle +
            (opts.hint ? '<span class="apb-hint">' + esc(opts.hint) + '</span>' : '') + '</div>';
    }

    function inspAparenciaMenuSecoes(estilo, prefixo, pg) {
        const e = normalizarEstiloMenuSecoes(estilo, prefixo === 'menuSecoes' ? 16 : 18);
        let html = '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Aparência do menu de seções</div>' +
            campo('Estilo dos itens', prefixo + 'Forma', e.forma, {
                tipo: 'select',
                opcoes: [
                    { v: 'link', l: 'Link (padrão)' },
                    { v: 'pilula', l: 'Pílula' },
                    { v: 'botao', l: 'Botão' }
                ]
            }) +
            campo('Alinhamento', prefixo + 'Alinhamento', e.alinhamento, {
                tipo: 'select',
                opcoes: [
                    { v: 'left', l: 'Esquerda' },
                    { v: 'center', l: 'Centro' },
                    { v: 'right', l: 'Direita' }
                ]
            }) +
            campo('Espaço entre os itens', prefixo + 'Gap', e.gap, { tipo: 'range', min: 0, max: 48, step: 1, sufixo: ' px' }) +
            campo('Efeito ao passar o cursor', prefixo + 'Efeito', e.efeito, {
                tipo: 'select',
                opcoes: [
                    { v: '', l: 'Nenhum' },
                    { v: 'sublinhado', l: 'Sublinhado' },
                    { v: 'elevar', l: 'Elevar' },
                    { v: 'sombra', l: 'Sombra' }
                ]
            }) +
            campo('Espessura do contorno', prefixo + 'BordaLargura', e.bordaLargura, { tipo: 'range', min: 0, max: 4, step: 1, sufixo: ' px', hint: 'No estilo Link o contorno é a linha inferior; em Pílula e Botão ele cerca o item.' }) +
            campo('Cantos arredondados', prefixo + 'Raio', e.raio, {
                tipo: 'range', min: 0, max: 30, step: 1, sufixo: ' px',
                hint: 'No estilo Link não há cantos. Em Pílula o canto é sempre totalmente arredondado; em Botão vale este valor.'
            }) +
            '<div class="apb-divider"></div>' +
            campo('Personalizar cores', prefixo + 'CoresAtivo', e.coresAtivo, { tipo: 'checkbox' });
        if (!e.coresAtivo) {
            html += '<p class="apb-hint">Desligado: o menu usa as cores do tema. Ligue para escolher fundo, texto e contorno nos estados normal e hover.</p>';
            return html;
        }
        const pad = padraoCoresMenuSecoes(e, pg);
        return html +
            '<div class="apb-insp-head">Cores do menu</div>' +
            campo('Fundo (normal)', prefixo + 'Fundo', e.fundo || pad.fundo, { tipo: 'color' }) +
            campo('Texto (normal)', prefixo + 'Texto', e.texto || pad.texto, { tipo: 'color', semCores: true }) +
            campo('Contorno (normal)', prefixo + 'Borda', e.bordaCor || pad.bordaCor, { tipo: 'color', semCores: true }) +
            '<div class="apb-insp-head">Ao passar o cursor</div>' +
            campo('Fundo (hover)', prefixo + 'HoverFundo', e.hoverFundo || pad.hoverFundo, { tipo: 'color', semCores: true }) +
            campo('Texto (hover)', prefixo + 'HoverTexto', e.hoverTexto || pad.hoverTexto, { tipo: 'color', semCores: true }) +
            campo('Contorno (hover)', prefixo + 'HoverBorda', e.hoverBorda || pad.hoverBorda, { tipo: 'color', semCores: true });
    }

    function inspMenu() {
        const menu = estado.menu || menuPadrao(estado.paginas);
        const itens = menu.itens || [];
        const atual = paginaAtual();
        const linhas = itens.map(function (item, indice) {
            const pg = paginaPorId(item.paginaId);
            if (!pg) return '';
            const rotulo = item.texto || pg.nome;
            return '<div class="apb-menu-row" data-apb-menu-item="' + esc(item.paginaId) + '">' +
                '<label class="apb-menu-toggle" title="Mostrar esta página no menu">' +
                '<input type="checkbox" data-apb-menu-visivel="' + esc(item.paginaId) + '"' + (item.visivel !== false ? ' checked' : '') + '>' +
                '<span class="apb-sr-only">Mostrar ' + esc(pg.nome) + ' no menu</span>' +
                '</label>' +
                '<input class="apb-input apb-menu-texto" type="text" data-apb-menu-texto="' + esc(item.paginaId) + '" value="' + esc(rotulo) + '" placeholder="' + esc(pg.nome) + '" aria-label="Texto do item da página ' + esc(pg.nome) + '">' +
                '<div class="apb-menu-row-btns">' +
                '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-menu-acao="up" data-apb-menu-pagina="' + esc(item.paginaId) + '" title="Subir" aria-label="Subir ' + esc(pg.nome) + '"' + (indice === 0 ? ' disabled' : '') + '>↑</button>' +
                '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-menu-acao="down" data-apb-menu-pagina="' + esc(item.paginaId) + '" title="Descer" aria-label="Descer ' + esc(pg.nome) + '"' + (indice === itens.length - 1 ? ' disabled' : '') + '>↓</button>' +
                '</div>' +
                '</div>';
        }).join('');
        return '<div class="apb-insp-head">Menu do site <span class="apb-tag">visual fixo</span></div>' +
            campo('Mostrar menu em todas as páginas', 'menuAtivo', menu.ativo !== false, { tipo: 'checkbox' }) +
            campo('Nome do site (opcional)', 'menuTitulo', menu.titulo || '', { placeholder: atual ? atual.nome : 'Meu site', hint: 'Aparece à esquerda do menu. Deixe vazio para exibir só os links.' }) +
            '<div class="apb-menu-editor">' + (linhas || '<p class="apb-hint">Nenhuma página no menu.</p>') + '</div>' +
            '<p class="apb-hint">Marque as páginas que devem aparecer, edite o texto de cada item e use ↑ ↓ para mudar a ordem.</p>';
    }

    function inspMenuSecoes(pg) {
        const menu = (pg && pg.menuSecoes) || menuSecoesPadrao(pg);
        const itens = menu.itens || [];
        const linhas = itens.map(function (item, indice) {
            const sec = (pg.secoes || []).find(function (s) { return s.id === item.secaoId; });
            if (!sec) return '';
            const rotulo = item.texto || rotuloSecaoPadrao(pg, sec);
            return '<div class="apb-menu-row" data-apb-ms-item="' + esc(sec.id) + '">' +
                '<label class="apb-menu-toggle" title="Mostrar esta seção no menu">' +
                '<input type="checkbox" data-apb-ms-visivel="' + esc(sec.id) + '"' + (item.visivel !== false ? ' checked' : '') + '>' +
                '<span class="apb-sr-only">Mostrar ' + esc(rotulo) + ' no menu de seções</span>' +
                '</label>' +
                '<input class="apb-input apb-menu-texto" type="text" data-apb-ms-texto="' + esc(sec.id) + '" value="' + esc(rotulo) + '" placeholder="' + esc(rotuloSecaoPadrao(pg, sec)) + '" aria-label="Texto do item da seção ' + esc(rotulo) + '">' +
                '<div class="apb-menu-row-btns">' +
                '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-ms-acao="up" data-apb-ms-secao="' + esc(sec.id) + '" title="Subir" aria-label="Subir ' + esc(rotulo) + '"' + (indice === 0 ? ' disabled' : '') + '>↑</button>' +
                '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-ms-acao="down" data-apb-ms-secao="' + esc(sec.id) + '" title="Descer" aria-label="Descer ' + esc(rotulo) + '"' + (indice === itens.length - 1 ? ' disabled' : '') + '>↓</button>' +
                '</div>' +
                '</div>';
        }).join('');
        return '<div class="apb-insp-head">Menu de seções</div>' +
            campo('Mostrar menu de seções nesta página', 'menuSecoesAtivo', menu.ativo !== false, { tipo: 'checkbox' }) +
            inspAparenciaMenuSecoes(menu.estilo, 'menuSecoes', pg) +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Itens do menu</div>' +
            '<div class="apb-menu-editor">' + (linhas || '<p class="apb-hint">Nenhuma seção nesta página ainda.</p>') + '</div>' +
            '<p class="apb-hint">O menu de seções aparece no topo da página exportada e leva direto a cada seção. As âncoras são criadas automaticamente. A aparência acima vale apenas para este menu; o menu do site mantém o visual fixo.</p>';
    }

    function inspPagina(pg) {
        if (!pg) return '<div class="apb-insp-empty">Nenhuma página aberta.</div>';
        const fontes = Object.keys(FONTES).map(function (f) { return { v: f, l: f }; });
        return '<div class="apb-insp-head">Página <span class="apb-tag">' + pg.secoes.length + ' seção(ões)</span></div>' +
            campo('Nome da página', 'paginaNome', pg.nome, { placeholder: 'Ex.: Sobre o escritório' }) +
            campo('Endereço (slug)', 'paginaSlug', pg.slug, { hint: 'Vira o nome do arquivo exportado: ' + pg.slug + '.html' }) +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Tema</div>' +
            campo('Cor principal', 'temaPrimaria', pg.tema.primaria, { tipo: 'color' }) +
            campo('Cor de fundo', 'temaFundo', pg.tema.fundo, { tipo: 'color', semCores: true }) +
            campo('Cor do texto', 'temaTexto', pg.tema.texto, { tipo: 'color', semCores: true }) +
            campo('Fonte', 'temaFonte', pg.tema.fonte, { tipo: 'select', opcoes: fontes }) +
            campo('Largura do conteúdo (prévia)', 'temaLargura', pg.tema.largura, { tipo: 'range', min: 640, max: 1400, step: 20, sufixo: ' px', hint: 'Vale para a prévia no editor. O HTML exportado ocupa toda a largura da janela.' }) +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Busca e compartilhamento</div>' +
            campo('Título para buscadores', 'seoTitulo', pg.seo.titulo, { placeholder: pg.nome, hint: 'Se ficar vazio, o nome da página é usado.' }) +
            campo('Descrição', 'seoDescricao', pg.seo.descricao, { tipo: 'textarea', rows: 3, placeholder: 'Resumo exibido nos resultados de busca.' }) +
            '<div class="apb-divider"></div>' +
            inspMenu() +
            '<div class="apb-divider"></div>' +
            inspMenuSecoes(pg) +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Seções na exportação</div>' +
            campo('Como as seções começam', 'paginaSecoesExpandidas', pg.secoesExpandidas ? 'sim' : 'nao', {
                tipo: 'select',
                opcoes: [
                    { v: 'nao', l: 'Ocultas, com botão Expandir (padrão)' },
                    { v: 'sim', l: 'Expandidas, com botão Ocultar' }
                ],
                hint: 'Vale para todas as seções desta página na prévia e no HTML exportado. O visitante ainda pode abrir e fechar cada uma.'
            }) +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Adicionar</div>' +
            '<div class="apb-insp-actions">' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-page-action="add-secao" data-preset="conteudo">+ Conteúdo</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-page-action="add-secao" data-preset="hero">+ Hero</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-page-action="add-secao" data-preset="destaque">+ Destaque</button>' +
            '</div>' +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-actions">' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-page-action="exportar">Exportar HTML</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-page-action="dup">Duplicar</button>' +
            '<button class="apb-btn apb-btn--sm apb-btn--danger" type="button" data-apb-page-action="del">Excluir</button>' +
            '</div>';
    }

    // Controles de fundo: o Hero e o Destaque ganham cor, degradê e imagem;
    // as demais seções mantêm apenas o fundo personalizado por cor.
    function inspAparenciaSecao(sec) {
        const tipo = tipoFundoSecao(sec);
        if (!secaoAceitaFundoAvancado(sec)) {
            return campo('Fundo personalizado', 'secaoFundoAtivo', tipo !== '', { tipo: 'checkbox' }) +
                (tipo !== ''
                    ? campo('Cor de fundo', 'secaoFundo', sec.fundo || '#ffffff', { tipo: 'color', hint: 'O texto da seção ajusta sozinho para ficar legível sobre essa cor.' }) +
                        '<p class="apb-hint">Escolha uma cor clara ou escura: títulos, texto, links e citações mudam de cor automaticamente para manter o contraste.</p>'
                    : '<p class="apb-hint">Sem cor personalizada, a seção usa o fundo do estilo escolhido acima.</p>');
        }
        let html = campo('Fundo', 'secaoTipoFundo', tipo, {
            tipo: 'select',
            opcoes: [
                { v: '', l: 'Do estilo da seção' },
                { v: 'cor', l: 'Cor sólida' },
                { v: 'degrade', l: 'Degradê' },
                { v: 'imagem', l: 'Imagem de fundo' }
            ],
            hint: 'O fundo personalizado substitui o fundo do estilo escolhido.'
        });
        if (tipo === 'cor') {
            html += campo('Cor de fundo', 'secaoFundo', sec.fundo || '#ffffff', { tipo: 'color', hint: 'O texto da seção ajusta sozinho para ficar legível sobre essa cor.' });
        } else if (tipo === 'degrade') {
            html += campo('Primeira cor', 'secaoGradienteCor1', sec.gradienteCor1, { tipo: 'color' }) +
                campo('Segunda cor', 'secaoGradienteCor2', sec.gradienteCor2, { tipo: 'color' }) +
                campo('Ângulo do degradê', 'secaoGradienteAngulo', sec.gradienteAngulo, { tipo: 'range', min: 0, max: 360, step: 5, sufixo: '°' }) +
                '<p class="apb-hint">O texto escolhe sozinho entre claro e escuro conforme a média das duas cores.</p>';
        } else if (tipo === 'imagem') {
            const url = /^data:/i.test(sec.fundoImagem || '') ? '' : (sec.fundoImagem || '');
            html += campo('Endereço da imagem', 'secaoFundoImagemUrl', url, { placeholder: 'https://... ou envie um arquivo', hint: 'Prefira enviar a imagem para que a página funcione sem internet.' }) +
                '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="upload-fundo">Enviar imagem do computador</button>' +
                (sec.fundoImagem ? '<button class="apb-btn apb-btn--sm apb-btn--danger" type="button" data-apb-sec-action="remover-fundo-imagem">Remover imagem</button>' : '') +
                campo('Escurecer a imagem', 'secaoFundoImagemSobreposicao', sec.fundoImagemSobreposicao, { tipo: 'range', min: 0, max: 85, step: 5, sufixo: '%', hint: 'O véu escuro ajuda a manter o texto legível sobre a imagem.' }) +
                '<p class="apb-hint">A imagem é recortada para preencher a seção inteira. O texto fica claro para contrastar com o véu.</p>';
        }
        return html;
    }

    function inspSecao(sec) {
        const presets = Object.keys(PRESETS).map(function (p) { return { v: p, l: PRESETS[p].nome }; });
        return '<div class="apb-insp-head">Seção <span class="apb-tag">' + (PRESETS[sec.preset] ? PRESETS[sec.preset].nome : 'Conteúdo') + '</span></div>' +
            campo('Título', 'secaoTitulo', sec.titulo, { placeholder: 'Título da seção' }) +
            campo('Subtítulo', 'secaoSubtitulo', sec.subtitulo, { placeholder: 'Subtítulo (opcional)' }) +
            campo('Estilo da seção', 'secaoPreset', sec.preset, { tipo: 'select', opcoes: presets, hint: PRESETS[sec.preset] ? PRESETS[sec.preset].dica : '' }) +
            (secaoAceitaFundoAvancado(sec)
                ? campo('Alinhamento do título', 'secaoAlinhamento', sec.alinhamento, {
                    tipo: 'select',
                    opcoes: [{ v: 'left', l: 'À esquerda' }, { v: 'center', l: 'Centralizado' }, { v: 'right', l: 'À direita' }],
                    hint: 'Vale para o título e o subtítulo desta seção.'
                })
                : '') +
            inspAparenciaSecao(sec) +
            campo('Âncora (link direto)', 'secaoAncora', sec.ancora, { placeholder: 'ex.: contato', hint: 'Permite criar links para #' + esc(sec.ancora || 'ancora') + ' nesta página.' }) +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-head">Blocos (' + sec.blocos.length + ')</div>' +
            '<div class="apb-insp-actions">' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="add-texto">+ Texto</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="add-imagem">+ Imagem</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="add-link">+ Link</button>' +
            '</div>' +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-actions">' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="up">↑ Subir</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="down">↓ Descer</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-sec-action="dup">Duplicar</button>' +
            '<button class="apb-btn apb-btn--sm apb-btn--danger" type="button" data-apb-sec-action="del">Excluir</button>' +
            '</div>';
    }

    function inspBloco(b) {
        const alinhamentos = [{ v: 'left', l: 'À esquerda' }, { v: 'center', l: 'Centralizado' }, { v: 'right', l: 'À direita' }];
        const temBotaoInline = /class=["'][^"']*\brichtext-btn\b/.test(String(b.html || ''));
        const temLinkInline = /<a\b[^>]*\bhref=/i.test(String(b.html || ''));
        const dicaBotao = temLinkInline
            ? '<div class="apb-insp-actions">' +
                '<button class="apb-btn apb-btn--sm" type="button" data-apb-editar-link="1">' + (temBotaoInline ? 'Editar botão do texto' : 'Editar link do texto') + '</button>' +
                (temBotaoInline ? '<button class="apb-btn apb-btn--sm" type="button" data-apb-aparencia-botao="1">Aparência do botão</button>' : '') +
              '</div>' +
              '<p class="apb-hint">' + (temBotaoInline
                  ? 'Clique no botão dentro do texto (ou use os botões acima) para editar texto, endereço, fundo, formato e cores.'
                  : 'Clique no link dentro do texto (ou use o botão acima) para editar o texto e o endereço.') + '</p>'
            : '';
        let especifico = '';
        if (b.tipo === 'titulo') {
            especifico = campo('Texto do título', 'blocoTexto', b.texto, { placeholder: 'Título' }) +
                campo('Nível', 'blocoNivel', b.nivel, { tipo: 'select', opcoes: [{ v: 'h2', l: 'H2 — grande' }, { v: 'h3', l: 'H3 — médio' }, { v: 'h4', l: 'H4 — pequeno' }] }) +
                campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos });
        } else if (b.tipo === 'texto' || b.tipo === 'lista') {
            especifico = campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos }) +
                '<p class="apb-hint">Edite o conteúdo diretamente na página. Use a barra de formatação que aparece ao clicar no texto.</p>' +
                dicaBotao;
        } else if (b.tipo === 'citacao') {
            especifico = campo('Autor (opcional)', 'blocoAutor', b.autor || '', { placeholder: 'Nome do autor' }) +
                campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos }) +
                campo('Fundo personalizado', 'blocoCitacaoFundoAtivo', b.fundoAtivo === true, { tipo: 'checkbox', hint: 'Desligado = fundo suave do tema.' }) +
                (b.fundoAtivo ? campo('Cor de fundo', 'blocoCitacaoFundo', b.fundo || '#eef2ff', { tipo: 'color', hint: 'O texto muda automaticamente entre claro e escuro para manter a leitura.' }) : '') +
                '<p class="apb-hint">Edite a citação na página.</p>' +
                dicaBotao;
        } else if (b.tipo === 'imagem') {
            especifico = campo('Endereço da imagem', 'blocoImagemUrl', b.src, { placeholder: 'https://... ou envie um arquivo', hint: 'Prefira enviar a imagem para que a página funcione sem internet.' }) +
                '<button class="apb-btn apb-btn--sm" type="button" data-apb-block-action="upload">Enviar imagem do computador</button>' +
                campo('Texto alternativo', 'blocoAlt', b.alt, { placeholder: 'Descreva a imagem para acessibilidade' }) +
                campo('Legenda', 'blocoLegenda', b.legenda, { placeholder: 'Legenda (opcional)' }) +
                campo('Imagem pequena', 'blocoImagemPequena', b.pequena === true, { tipo: 'checkbox' }) +
                '<p class="apb-hint">Quando marcada, a imagem fica reduzida e mostra “Clique para ampliar a imagem” embaixo dela.</p>' +
                campo('Texto ao lado da imagem', 'blocoTextoLadoAtivo', b.textoLadoAtivo === true, { tipo: 'checkbox' }) +
                (b.textoLadoAtivo ? '<p class="apb-hint">Escreva o texto no espaço ao lado da imagem, aqui no canvas. No celular ele desce para baixo da imagem.</p>' : '') +
                campo('Imagem ao lado', 'blocoImgLadoAtivo', b.imgLadoAtivo === true, { tipo: 'checkbox' }) +
                (b.imgLadoAtivo
                    ? '<p class="apb-hint">A segunda imagem fica à direita da primeira; no celular ela desce para baixo. Ela substitui o texto ao lado — as duas opções não ficam ativas ao mesmo tempo.</p>' +
                        campo('Endereço da imagem ao lado', 'blocoImgLadoUrl', b.imgLadoSrc, { placeholder: 'https://... ou envie um arquivo' }) +
                        '<button class="apb-btn apb-btn--sm" type="button" data-apb-block-action="upload-lado">Enviar segunda imagem do computador</button>' +
                        campo('Texto alternativo da segunda imagem', 'blocoImgLadoAlt', b.imgLadoAlt, { placeholder: 'Descreva a segunda imagem' }) +
                        campo('Legenda da segunda imagem', 'blocoImgLadoLegenda', b.imgLadoLegenda, { placeholder: 'Legenda (opcional)' }) +
                        campo('Segunda imagem pequena', 'blocoImgLadoPequena', b.imgLadoPequena === true, { tipo: 'checkbox' }) +
                        '<p class="apb-hint">Pequena = 40% da coluna, já com link para ampliar. A pergunta aparece ao inserir a imagem; esta caixa permite mudar depois. Use “Largura da segunda imagem” para ajustar o tamanho livremente (15% a 100%).</p>' +
                        campo('Largura da segunda imagem', 'blocoImgLadoLargura', b.imgLadoLargura, { tipo: 'range', min: 15, max: 100, step: 5, sufixo: '%' }) +
                        campo('Permitir ampliar a segunda imagem', 'blocoImgLadoAmpliavel', b.imgLadoAmpliavel === true, { tipo: 'checkbox' })
                    : '') +
                campo('Largura', 'blocoImagemLargura', b.largura, { tipo: 'range', min: 15, max: (b.textoLadoAtivo || b.imgLadoAtivo) ? 70 : 100, step: 5, sufixo: '%' }) +
                campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos });
        } else if (b.tipo === 'atores') {
            const itens = Array.isArray(b.itens) ? b.itens : [];
            const pgAtual = paginaAtual();
            const corTema = pgAtual && pgAtual.tema ? pgAtual.tema.primaria : '#2563eb';
            const linhas = itens.map(function (item, indice) {
                const id = esc(item.id);
                const rotulo = item.titulo || 'Ator ' + (indice + 1);
                const slotsImg = [1, 2, 3].map(function (n) {
                    const c = camposImagemAtor(n);
                    const src = item[c.imagem] || '';
                    const leg = item[c.legenda] || '';
                    return '<div class="apb-ator-img-slot">' +
                        '<div class="apb-ator-img-slot-head"><strong>Imagem ' + n + '</strong>' +
                        (src ? '<span class="apb-tag">preenchida</span>' : '<span class="apb-hint">opcional</span>') + '</div>' +
                        '<div class="apb-field"><label>Endereço da imagem ' + n + '</label>' +
                        '<input class="apb-input" type="text" data-apb-ator-campo="imagem" data-apb-ator-slot="' + n + '" data-apb-ator-id="' + id + '" value="' + esc(src) + '" placeholder="https://... ou endereço data:image" aria-label="Imagem ' + n + ' da jornada do ator ' + (indice + 1) + '"></div>' +
                        '<div class="apb-menu-row-btns"><button class="apb-btn apb-btn--sm" type="button" data-apb-ator-imagem="' + id + '" data-apb-ator-slot="' + n + '">Enviar imagem ' + n + '</button>' +
                        (src ? '<button class="apb-btn apb-btn--sm" type="button" data-apb-ator-acao="img-del" data-apb-ator-slot="' + n + '" data-apb-ator-id="' + id + '">Remover</button>' : '') + '</div>' +
                        '<div class="apb-field"><label>Legenda ' + n + '</label>' +
                        '<input class="apb-input" type="text" data-apb-ator-campo="legenda" data-apb-ator-slot="' + n + '" data-apb-ator-id="' + id + '" value="' + esc(leg) + '" placeholder="Ex.: Etapas da jornada" aria-label="Legenda ' + n + ' da jornada do ator ' + (indice + 1) + '"></div>' +
                        '</div>';
                }).join('');
                return '<div class="apb-ator-card" data-apb-ator-item="' + id + '">' +
                    '<div class="apb-ator-editor-head"><strong>Ator ' + (indice + 1) + '</strong>' +
                    '<div class="apb-menu-row-btns">' +
                    '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-ator-acao="up" data-apb-ator-id="' + id + '" title="Subir" aria-label="Subir ' + esc(rotulo) + '"' + (indice === 0 ? ' disabled' : '') + '>↑</button>' +
                    '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-ator-acao="down" data-apb-ator-id="' + id + '" title="Descer" aria-label="Descer ' + esc(rotulo) + '"' + (indice === itens.length - 1 ? ' disabled' : '') + '>↓</button>' +
                    '<button class="apb-icon-btn apb-menu-btn apb-ator-remover" type="button" data-apb-ator-acao="del" data-apb-ator-id="' + id + '" title="Remover ator" aria-label="Remover ' + esc(rotulo) + '">×</button>' +
                    '</div></div>' +
                    '<div class="apb-field"><label>Nome do ator</label>' +
                    '<input class="apb-input" type="text" data-apb-ator-campo="titulo" data-apb-ator-id="' + id + '" value="' + esc(item.titulo || '') + '" placeholder="Ator ' + (indice + 1) + '" aria-label="Nome do ator ' + (indice + 1) + '"></div>' +
                    '<div class="apb-field"><label>Descrição</label>' +
                    '<textarea class="apb-textarea" rows="3" data-apb-ator-campo="descricao" data-apb-ator-id="' + id + '" placeholder="Qual é o papel deste ator?" aria-label="Descrição do ator ' + (indice + 1) + '">' + esc(item.descricao || '') + '</textarea></div>' +
                    '<div class="apb-field"><label>Cor do cartão</label>' +
                    '<div class="apb-ator-cor-row"><input class="apb-input" type="color" data-apb-ator-campo="cor" data-apb-ator-id="' + id + '" value="' + esc(item.cor || corTema) + '" aria-label="Cor do ator ' + (indice + 1) + '">' +
                    (item.cor ? '<button class="apb-btn apb-btn--sm" type="button" data-apb-ator-acao="cor-tema" data-apb-ator-id="' + id + '">Usar cor do tema</button>' : '') +
                    '</div><span class="apb-hint">Sem cor própria, o cartão usa a cor principal da página. O texto se ajusta para manter contraste.</span></div>' +
                    '<div class="apb-field"><label>Imagens da jornada (até 3)</label>' +
                    '<div class="apb-ator-img-slots">' + slotsImg + '</div>' +
                    '<span class="apb-hint">As imagens aparecem pequenas, lado a lado. Cada uma pode ser ampliada no site exportado e ter legenda própria.</span></div>' +
                    '<div class="apb-field"><label>Endereço (URL) — opcional</label>' +
                    '<input class="apb-input" type="text" data-apb-ator-campo="url" data-apb-ator-id="' + id + '" value="' + esc(item.url || '') + '" placeholder="https://..." aria-label="Endereço do ator ' + (indice + 1) + '"></div>' +
                    '<div class="apb-field"><label>Texto do link</label>' +
                    '<input class="apb-input" type="text" data-apb-ator-campo="textoLink" data-apb-ator-id="' + id + '" value="' + esc(item.textoLink || '') + '" placeholder="Ex.: Ver tutorial" aria-label="Texto do link do ator ' + (indice + 1) + '"></div>' +
                    '<div class="apb-ator-editor-actions">' +
                    '<button class="apb-btn apb-btn--sm apb-ator-remover" type="button" data-apb-ator-acao="del" data-apb-ator-id="' + id + '" title="Excluir ' + esc(rotulo) + '" aria-label="Excluir ' + esc(rotulo) + '">Excluir ator</button>' +
                    '</div>' +
                    '</div>';
            });
            especifico = '<div class="apb-insp-head">Atores <span class="apb-tag">' + itens.length + '/' + LIMITES.itensAtores + '</span></div>' +
                '<p class="apb-hint">Cada ator vira um cartão com [+] / [-]: o texto fica ao lado. Até 3 imagens por ator aparecem lado a lado, cada uma com sua legenda e ampliação no site exportado, sem JavaScript.</p>' +
                '<div class="apb-divider"></div>' +
                '<div class="apb-ator-editor">' + (linhas || '<p class="apb-hint">Nenhum ator ainda. Comece adicionando o primeiro.</p>') + '</div>' +
                '<button class="apb-btn apb-btn--sm" type="button" data-apb-ator-acao="add">+ Adicionar ator</button>' +
                '<p class="apb-hint">Use ↑ ↓ para mudar a ordem e “Excluir ator” (ou ×) para remover. Limite de ' + LIMITES.itensAtores + ' atores.</p>';
        } else if (b.tipo === 'etapas') {
            const itens = Array.isArray(b.itens) ? b.itens : [];
            const linhas = itens.map(function (item, indice) {
                const id = esc(item.id);
                const rotulo = item.titulo || 'Etapa ' + (indice + 1);
                return '<div class="apb-etapa-editor" data-apb-etapa-item="' + id + '">' +
                    '<div class="apb-etapa-editor-head"><strong>Etapa ' + (indice + 1) + '</strong>' +
                    '<div class="apb-menu-row-btns">' +
                    '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-etapa-acao="up" data-apb-etapa-id="' + id + '" title="Subir" aria-label="Subir ' + esc(rotulo) + '"' + (indice === 0 ? ' disabled' : '') + '>↑</button>' +
                    '<button class="apb-icon-btn apb-menu-btn" type="button" data-apb-etapa-acao="down" data-apb-etapa-id="' + id + '" title="Descer" aria-label="Descer ' + esc(rotulo) + '"' + (indice === itens.length - 1 ? ' disabled' : '') + '>↓</button>' +
                    '<button class="apb-icon-btn apb-menu-btn apb-etapa-remover" type="button" data-apb-etapa-acao="del" data-apb-etapa-id="' + id + '" title="Remover etapa" aria-label="Remover ' + esc(rotulo) + '">×</button>' +
                    '</div></div>' +
                    '<div class="apb-field"><label>Título da etapa</label>' +
                    '<input class="apb-input" type="text" data-apb-etapa-campo="titulo" data-apb-etapa-id="' + id + '" value="' + esc(item.titulo || '') + '" placeholder="Etapa ' + (indice + 1) + '" aria-label="Título da etapa ' + (indice + 1) + '"></div>' +
                    '<div class="apb-field"><label>Descrição</label>' +
                    '<textarea class="apb-textarea" rows="3" data-apb-etapa-campo="descricao" data-apb-etapa-id="' + id + '" placeholder="O que acontece nesta etapa?" aria-label="Descrição da etapa ' + (indice + 1) + '">' + esc(item.descricao || '') + '</textarea></div>' +
                    '<div class="apb-field"><label>Endereço (URL) — opcional</label>' +
                    '<input class="apb-input" type="text" data-apb-etapa-campo="url" data-apb-etapa-id="' + id + '" value="' + esc(item.url || '') + '" placeholder="https://..." aria-label="Endereço da etapa ' + (indice + 1) + '"></div>' +
                    '<div class="apb-field"><label>Texto do link</label>' +
                    '<input class="apb-input" type="text" data-apb-etapa-campo="textoLink" data-apb-etapa-id="' + id + '" value="' + esc(item.textoLink || '') + '" placeholder="Ex.: Abrir site" aria-label="Texto do link da etapa ' + (indice + 1) + '"></div>' +
                    '</div>';
            }).join('');
            const corAtiva = !!(b.corAtiva && b.cor);
            especifico = '<div class="apb-insp-head">Etapas <span class="apb-tag">' + itens.length + '/' + LIMITES.itensEtapas + '</span></div>' +
                '<p class="apb-hint">Cada etapa vira um chevron na página. Edite o título, a descrição e, se quiser, um link com texto visível.</p>' +
                '<div class="apb-divider"></div>' +
                '<div class="apb-insp-head">Aparência e tamanho</div>' +
                campo('Cor própria para as etapas', 'blocoEtapasCorAtivo', corAtiva, { hint: 'Desligado = cor principal do tema.' }) +
                (corAtiva
                    ? campo('Cor de fundo das etapas', 'blocoEtapasCor', b.cor || '#2563eb', {
                        tipo: 'color',
                        hint: 'A cor do texto e do número é escolhida automaticamente para manter contraste.'
                    })
                    : '<p class="apb-hint">As etapas usam a cor principal do tema desta página.</p>') +
                campo('Altura de cada etapa', 'blocoEtapasAltura', b.altura, { tipo: 'range', min: 20, max: 240, step: 4, sufixo: ' px' }) +
                campo('Largura de cada etapa', 'blocoEtapasLarguraItem', b.larguraEtapa, { tipo: 'range', min: 120, max: 320, step: 5, sufixo: ' px' }) +
                campo('Largura do bloco', 'blocoEtapasLargura', b.largura, { tipo: 'range', min: 25, max: 100, step: 5, sufixo: '%' }) +
                campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos }) +
                '<div class="apb-divider"></div>' +
                '<div class="apb-etapas-editor">' + (linhas || '<p class="apb-hint">Nenhuma etapa ainda.</p>') + '</div>' +
                '<button class="apb-btn apb-btn--sm" type="button" data-apb-etapa-acao="add">+ Adicionar etapa</button>' +
                '<p class="apb-hint">Use ↑ ↓ para mudar a ordem e × para remover. Limite de ' + LIMITES.itensEtapas + ' etapas.</p>';
        } else if (b.tipo === 'video') {
            especifico = campo('URL do vídeo', 'blocoVideoUrl', b.url, {
                placeholder: 'https://youtube.com/watch?v=... ou vimeo.com/123456',
                hint: 'Cole um link do YouTube ou do Vimeo. O player é criado automaticamente na prévia e na exportação.'
            }) +
                campo('Largura', 'blocoVideoLargura', b.largura, { tipo: 'range', min: 25, max: 100, step: 5, sufixo: '%' }) +
                campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos });
        } else if (b.tipo === 'link') {
            const corAtiva = !!(b.btnFundo || b.btnTexto);
            especifico = campo('Texto exibido no link', 'blocoTexto', b.texto, { placeholder: 'Ex.: Tutorial', hint: 'É o texto que o visitante vê e clica. O endereço fica só por trás dele.' }) +
                campo('Endereço (URL)', 'blocoHref', b.href, { placeholder: 'https://... ou #ancora', hint: 'Para onde o link leva. Pode ser http(s), mailto:, tel: ou #âncora.' }) +
                campo('Estilo', 'blocoEstilo', b.estilo, { tipo: 'select', opcoes: [{ v: 'botao', l: 'Botão' }, { v: 'link', l: 'Link de texto' }] }) +
                (b.estilo === 'botao'
                    ? '<div class="apb-divider"></div>' +
                        '<div class="apb-insp-head">Aparência do botão</div>' +
                        campo('Tamanho do botão', 'blocoBtnTamanho', b.btnTamanho, {
                            tipo: 'select',
                            opcoes: [{ v: 'pequeno', l: 'Pequeno' }, { v: 'medio', l: 'Médio' }, { v: 'grande', l: 'Grande' }],
                            hint: 'Vale para a prévia no editor e para o botão no HTML exportado.'
                        }) +
                        campo('Personalizar cor do botão', 'blocoBtnCorAtivo', corAtiva, { tipo: 'checkbox' }) +
                        (corAtiva
                            ? campo('Cor de fundo do botão', 'blocoBtnFundo', b.btnFundo || '#2563eb', { tipo: 'color' }) +
                                campo('Cor do texto do botão', 'blocoBtnTexto', b.btnTexto || '#ffffff', { tipo: 'color' }) +
                                '<p class="apb-hint">As cores escolhidas aparecem no editor e na exportação e substituem as cores automáticas do tema.</p>'
                            : '<p class="apb-hint">Sem personalizar, o botão usa a cor principal do tema e se ajusta a fundos escuros.</p>')
                    : '<p class="apb-hint">Tamanho e cor de botão valem quando o Estilo for “Botão”.</p>') +
                campo('Texto ao lado', 'blocoTextoLadoAtivo', b.textoLadoAtivo === true, { tipo: 'checkbox' }) +
                (b.textoLadoAtivo
                    ? '<p class="apb-hint">Digite o texto diretamente ao lado do botão, aqui no canvas. No celular ele desce para baixo.</p>'
                    : '') +
                campo('Abrir em nova aba', 'blocoNovaAba', b.novaAba, { tipo: 'checkbox' }) +
                campo('Alinhamento', 'blocoAlinhamento', b.alinhamento, { tipo: 'select', opcoes: alinhamentos });
        } else if (b.tipo === 'espacador') {
            especifico = campo('Altura', 'blocoAltura', b.altura, { tipo: 'range', min: 8, max: 200, step: 4, sufixo: ' px' });
        } else if (b.tipo === 'divisor') {
            especifico = '<p class="apb-hint">A linha divisória usa automaticamente a cor de borda do tema.</p>';
        }
        return '<div class="apb-insp-head">Bloco <span class="apb-tag">' + (TIPOS_BLOCO[b.tipo] || b.tipo) + '</span></div>' +
            especifico +
            '<div class="apb-divider"></div>' +
            '<div class="apb-insp-actions">' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-block-action="up">↑ Subir</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-block-action="down">↓ Descer</button>' +
            '<button class="apb-btn apb-btn--sm" type="button" data-apb-block-action="dup">Duplicar</button>' +
            '<button class="apb-btn apb-btn--sm apb-btn--danger" type="button" data-apb-block-action="del">Excluir</button>' +
            '</div>';
    }

    function renderInspector() {
        if (!refs.inspector) return;
        const b = blocoAtual();
        const s = (selecao.tipo === 'secao') ? secaoAtual() : null;
        if (b) refs.inspector.innerHTML = inspBloco(b);
        else if (s) refs.inspector.innerHTML = inspSecao(s);
        else refs.inspector.innerHTML = inspPagina(paginaAtual());
    }

    function mostrarFmtbar(el) {
        if (!refs.fmtbar || previa) return;
        posicionarFmtbar(el);
        refs.fmtbar.classList.add('apb-visivel');
        sincronizarFmtbar();
    }

    function esconderFmtbar() {
        if (refs.fmtbar) refs.fmtbar.classList.remove('apb-visivel');
    }

    function posicionarFmtbar(el) {
        if (!refs.fmtbar || !el) return;
        refs.fmtbar.classList.add('apb-visivel');
        const r = el.getBoundingClientRect();
        const largura = refs.fmtbar.offsetWidth || 330;
        const altura = refs.fmtbar.offsetHeight || 36;
        let esquerda = r.left + (r.width / 2) - (largura / 2);
        esquerda = Math.max(8, Math.min(esquerda, window.innerWidth - largura - 8));
        let topo = r.top - altura - 8;
        if (topo < 62) topo = Math.min(window.innerHeight - altura - 8, r.bottom + 8);
        refs.fmtbar.style.left = esquerda + 'px';
        refs.fmtbar.style.top = topo + 'px';
    }


    let campoAtivo = null;
    let fmtRange = null;
    let fmtCampo = null;
    let timerCanvas = null;

    function blocoDoEl(el) {
        const wrap = el.closest ? el.closest('[data-apb-block]') : null;
        return wrap ? acharBloco(wrap.dataset.apbBlock) : null;
    }

    function secaoDoEl(el) {
        const wrap = el.closest ? el.closest('[data-apb-sec]') : null;
        const pg = paginaAtual();
        if (!wrap || !pg) return null;
        return pg.secoes.find(function (s) { return s.id === wrap.dataset.apbSec; }) || null;
    }

    function flushInsp() {
        if (antesInsp === null) return;
        const atual = snapshot();
        if (atual !== antesInsp) empurrarHistorico(antesInsp);
        antesInsp = null;
    }

    function registrar(fn) {
        flushEdicao();
        flushInsp();
        const antes = snapshot();
        try {
            fn();
        } catch (erro) {
            console.error('APB:', erro);
            toast('Não foi possível concluir a ação.', 'erro');
            return false;
        }
        empurrarHistorico(antes);
        const pg = paginaAtual();
        if (pg) pg.atualizadoEm = agora();
        marcarSujo();
        renderTudo();
        return true;
    }

    // Ao duplicar um bloco de etapas, cada item precisa de um id novo (o id identifica o item no painel).
    function reidEtapas(b) {
        if (!b || b.tipo !== 'etapas' || !Array.isArray(b.itens)) return;
        const vistos = new Set();
        b.itens = b.itens.map(function (it) {
            const copia = clonar(it);
            copia.id = idUnico('', 'et', vistos);
            return copia;
        });
    }

    // O id do ator também é usado no lightbox da jornada, então precisa ser único após duplicar.
    function reidAtores(b) {
        if (!b || b.tipo !== 'atores' || !Array.isArray(b.itens)) return;
        const vistos = new Set();
        b.itens = b.itens.map(function (it) {
            const copia = clonar(it);
            copia.id = idUnico('', 'at', vistos);
            return copia;
        });
    }

    function copySecao(sec) {
        const copia = clonar(sec);
        copia.id = uid('sec');
        copia.ancora = '';
        copia.blocos = (copia.blocos || []).map(function (b) {
            const nb = clonar(b);
            nb.id = uid('blk');
            reidEtapas(nb);
            reidAtores(nb);
            return nb;
        });
        return copia;
    }

    function slugUnico(base, ignorarId) {
        const usados = new Set();
        estado.paginas.forEach(function (p) { if (p.id !== ignorarId) usados.add(p.slug); });
        let s = slugify(base || 'pagina');
        let n = 2;
        while (usados.has(s)) {
            s = slugify(base || 'pagina') + '-' + n;
            n += 1;
        }
        return s;
    }

    function acaoNovaPagina(nome) {
        if (estado.paginas.length >= LIMITES.paginas) {
            toast('Limite de ' + LIMITES.paginas + ' páginas atingido.', 'aviso');
            return;
        }
        registrar(function () {
            const pg = criarPagina(nome || 'Nova página');
            pg.slug = slugUnico(pg.slug);
            const i = estado.paginas.findIndex(function (p) { return p.id === estado.atualId; });
            estado.paginas.splice(i >= 0 ? i + 1 : estado.paginas.length, 0, pg);
            adicionarItemMenu(pg.id, pg.nome, i >= 0 ? estado.paginas[i].id : null);
            estado.atualId = pg.id;
            selecao = { tipo: 'pagina', id: null };
        });
    }

    function acaoIrParaPagina(id) {
        if (!estado.paginas.some(function (p) { return p.id === id; })) return;
        flushEdicao();
        flushInsp();
        estado.atualId = id;
        if (previa) {
            previaPaginaId = id;
            previaHashPendente = '';
        }
        selecao = { tipo: 'pagina', id: null };
        marcarSujo();
        renderTudo();
    }

    function acaoDuplicarPagina() {
        const atual = paginaAtual();
        if (!atual || estado.paginas.length >= LIMITES.paginas) {
            toast('Limite de páginas atingido.', 'aviso');
            return;
        }
        registrar(function () {
            const copia = clonar(atual);
            copia.id = uid('pg');
            copia.nome = texto(atual.nome + ' (cópia)', 120);
            copia.slug = slugUnico(slugify(copia.nome));
            copia.criadoEm = agora();
            copia.atualizadoEm = agora();
            copia.secoes = atual.secoes.map(copySecao);
            const mapaSecoes = {};
            atual.secoes.forEach(function (s, indice) {
                if (copia.secoes[indice]) mapaSecoes[s.id] = copia.secoes[indice].id;
            });
            const menuOriginal = copia.menuSecoes;
            const itensRemapeados = (menuOriginal && Array.isArray(menuOriginal.itens)) ? menuOriginal.itens.map(function (item) {
                const novoId = mapaSecoes[item.secaoId];
                if (!novoId) return null;
                return { secaoId: novoId, texto: item.texto, visivel: item.visivel !== false };
            }).filter(Boolean) : [];
            copia.menuSecoes = normalizarMenuSecoes({
                ativo: menuOriginal ? menuOriginal.ativo !== false : true,
                itens: itensRemapeados
            }, copia);
            const i = estado.paginas.findIndex(function (p) { return p.id === atual.id; });
            estado.paginas.splice(i + 1, 0, copia);
            adicionarItemMenu(copia.id, copia.nome, atual.id);
            estado.atualId = copia.id;
            selecao = { tipo: 'pagina', id: null };
        });
    }

    function acaoExcluirPagina() {
        const atual = paginaAtual();
        if (!atual) return;
        if (estado.paginas.length <= 1) {
            toast('Mantenha ao menos uma página no projeto.', 'aviso');
            return;
        }
        confirmar('Excluir esta página?', 'A página “' + atual.nome + '” e todo o seu conteúdo serão removidos. Você poderá desfazer.', 'Excluir', true).then(function (ok) {
            if (!ok) return;
            registrar(function () {
                const i = estado.paginas.findIndex(function (p) { return p.id === atual.id; });
                estado.paginas.splice(i, 1);
                removerItemMenu(atual.id);
                estado.atualId = estado.paginas[Math.max(0, i - 1)].id;
                selecao = { tipo: 'pagina', id: null };
            });
        });
    }

    function acaoNovaSecao(preset, depoisDe) {
        const pg = paginaAtual();
        if (!pg) return;
        if (pg.secoes.length >= LIMITES.secoes) {
            toast('Limite de seções por página atingido.', 'aviso');
            return;
        }
        registrar(function () {
            const sec = criarSecao(preset || 'conteudo');
            let indice = pg.secoes.length;
            if (depoisDe) {
                const i = pg.secoes.findIndex(function (s) { return s.id === depoisDe; });
                if (i >= 0) indice = i + 1;
            }
            pg.secoes.splice(indice, 0, sec);
            adicionarItemMenuSecao(pg, sec.id, indice > 0 ? pg.secoes[indice - 1].id : null);
            selecao = { tipo: 'secao', id: sec.id };
        });
        rolarParaSelecao();
    }

    function acaoMoverSecao(id, dir) {
        const pg = paginaAtual();
        if (!pg) return;
        const i = pg.secoes.findIndex(function (s) { return s.id === id; });
        const j = i + (dir === 'up' ? -1 : 1);
        if (i < 0 || j < 0 || j >= pg.secoes.length) return;
        registrar(function () {
            const tmp = pg.secoes[i];
            pg.secoes[i] = pg.secoes[j];
            pg.secoes[j] = tmp;
            selecao = { tipo: 'secao', id: id };
        });
        rolarParaSelecao();
    }

    function acaoDuplicarSecao(id) {
        const pg = paginaAtual();
        if (!pg || pg.secoes.length >= LIMITES.secoes) {
            toast('Limite de seções por página atingido.', 'aviso');
            return;
        }
        const i = pg.secoes.findIndex(function (s) { return s.id === id; });
        if (i < 0) return;
        registrar(function () {
            const copia = copySecao(pg.secoes[i]);
            copia.titulo = texto(copia.titulo + ' (cópia)', 200);
            pg.secoes.splice(i + 1, 0, copia);
            adicionarItemMenuSecao(pg, copia.id, id);
            selecao = { tipo: 'secao', id: copia.id };
        });
    }

    function acaoExcluirSecao(id) {
        const pg = paginaAtual();
        if (!pg) return;
        const sec = pg.secoes.find(function (s) { return s.id === id; });
        if (!sec) return;
        confirmar('Excluir esta seção?', 'A seção e todos os seus blocos serão removidos. Você poderá desfazer.', 'Excluir', true).then(function (ok) {
            if (!ok) return;
            registrar(function () {
                const i = pg.secoes.findIndex(function (s) { return s.id === id; });
                pg.secoes.splice(i, 1);
                removerItemMenuSecao(pg, id);
                selecao = { tipo: 'pagina', id: null };
            });
        });
    }

    function acaoAdicionarBloco(tipo, secId) {
        const pg = paginaAtual();
        if (!pg) return;
        flushEdicao();
        let sec = null;
        if (secId) sec = pg.secoes.find(function (s) { return s.id === secId; });
        if (!sec) sec = secaoAtual();
        if (!sec) sec = pg.secoes[pg.secoes.length - 1] || null;
        if (sec && sec.blocos.length >= LIMITES.blocos) {
            toast('Limite de blocos nesta seção atingido.', 'aviso');
            return;
        }
        let novo = null;
        registrar(function () {
            if (!sec) {
                sec = criarSecao('conteudo');
                pg.secoes.push(sec);
            }
            const b = criarBloco(tipo);
            sec.blocos.push(b);
            novo = b;
            selecao = { tipo: 'bloco', id: b.id };
        });
        if (novo) {
            if (tipo === 'imagem') {
                toast('Escolha uma imagem do computador ou informe um endereço no painel.');
                escolherImagem(novo.id);
            } else if (tipo === 'video') {
                toast('Cole a URL de um vídeo do YouTube ou do Vimeo no painel.');
            }
            rolarParaSelecao();
        }
    }

    function acaoMoverBloco(id, dir) {
        const sec = acharSecaoDoBloco(id);
        if (!sec) return;
        const i = sec.blocos.findIndex(function (b) { return b.id === id; });
        const j = i + (dir === 'up' ? -1 : 1);
        if (i < 0 || j < 0 || j >= sec.blocos.length) return;
        registrar(function () {
            const tmp = sec.blocos[i];
            sec.blocos[i] = sec.blocos[j];
            sec.blocos[j] = tmp;
            selecao = { tipo: 'bloco', id: id };
        });
        rolarParaSelecao();
    }

    function acaoDuplicarBloco(id) {
        const sec = acharSecaoDoBloco(id);
        if (!sec) return;
        if (sec.blocos.length >= LIMITES.blocos) {
            toast('Limite de blocos nesta seção atingido.', 'aviso');
            return;
        }
        const i = sec.blocos.findIndex(function (b) { return b.id === id; });
        if (i < 0) return;
        registrar(function () {
            const copia = clonar(sec.blocos[i]);
            copia.id = uid('blk');
            reidEtapas(copia);
            reidAtores(copia);
            sec.blocos.splice(i + 1, 0, copia);
            selecao = { tipo: 'bloco', id: copia.id };
        });
    }

    function acaoExcluirBloco(id) {
        const sec = acharSecaoDoBloco(id);
        if (!sec) return;
        registrar(function () {
            const i = sec.blocos.findIndex(function (b) { return b.id === id; });
            sec.blocos.splice(i, 1);
            selecao = { tipo: 'secao', id: sec.id };
        });
    }

    function escolherImagem(id, lado, atorId, slotAtor) {
        imagemAlvoId = id || (selecao.tipo === 'bloco' ? selecao.id : null);
        imagemAlvoLado = !!lado;
        imagemAlvoAtor = atorId || null;
        imagemAlvoAtorSlot = camposImagemAtor(slotAtor).slot;
        if (!imagemAlvoId) {
            toast('Selecione um bloco de imagem primeiro.', 'aviso');
            return;
        }
        if (refs.imgInput) {
            refs.imgInput.value = '';
            refs.imgInput.click();
        }
    }

    function escolherImagemFundoSecao(id) {
        const pg = paginaAtual();
        const sec = pg ? pg.secoes.find(function (s) { return s.id === id; }) : null;
        if (!sec) {
            toast('Selecione uma seção primeiro.', 'aviso');
            return;
        }
        imagemFundoSecaoId = sec.id;
        if (refs.secImgInput) {
            refs.secImgInput.value = '';
            refs.secImgInput.click();
        }
    }

    function aplicarImagemFundoSecao(id, src) {
        const pg = paginaAtual();
        const sec = pg ? pg.secoes.find(function (s) { return s.id === id; }) : null;
        if (!sec) return;
        registrar(function () {
            sec.fundoTipo = 'imagem';
            sec.fundoImagem = src;
            const sobre = parseInt(sec.fundoImagemSobreposicao, 10);
            if (!isFinite(sobre)) sec.fundoImagemSobreposicao = 55;
        });
    }

    function aoEditarCampo(el) {
        const campo = el.dataset.apbField || el.dataset.apbSecField;
        if (!campo) return;
        const rico = !el.dataset.singleLine;
        const valor = rico ? el.innerHTML : el.textContent;
        const pg = paginaAtual();
        const b = blocoDoEl(el);
        if (b) {
            if (campo === 'html') b.html = sanitizarHTML(valor);
            else if (campo === 'texto') b.texto = texto(valor, 600);
            else if (campo === 'legenda') b.legenda = texto(valor, 300);
            else if (campo === 'textoLado') b.textoLado = sanitizarHTML(valor);
            else if (campo === 'imgLadoLegenda') b.imgLadoLegenda = texto(valor, 300);
            else if (campo === 'autor') b.autor = texto(valor, 160);
            else return;
        } else {
            const s = secaoDoEl(el);
            if (!s) return;
            if (campo === 'titulo') {
                const velho = s.titulo;
                const velhoRotulo = rotuloSecaoPadrao(pg, s);
                s.titulo = texto(valor, 200);
                sincronizarRotuloMenuSecao(pg, s, velho, velhoRotulo);
                const itemMenuAtual = itemMenuSecao(pg, s.id);
                const rotuloAtual = itemMenuAtual ? (itemMenuAtual.texto || rotuloSecaoPadrao(pg, s)) : rotuloSecaoPadrao(pg, s);
                const linkPreview = refs.canvas ? refs.canvas.querySelector('[data-apb-ms-link="' + s.id + '"]') : null;
                if (linkPreview) linkPreview.textContent = rotuloAtual;
                atualizarTituloDaSecaoNaLista(s.id);
                const destaque = el.closest('.apb-sec');
                if (destaque) {
                    const item = refs.sectionsList ? refs.sectionsList.querySelector('[data-apb-secao-item="' + s.id + '"]') : null;
                    if (item) item.classList.add('apb-ativo');
                }
            } else if (campo === 'subtitulo') {
                s.subtitulo = texto(valor, 400);
            } else return;
        }
        if (pg) pg.atualizadoEm = agora();
        marcarSujo();
        if (rico) posicionarFmtbar(el);
    }

    function processarImagem(file) {
        return new Promise(function (resolve, reject) {
            if (!file) { reject('vazio'); return; }
            const tipos = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
            if (tipos.indexOf(file.type) < 0) { reject('formato'); return; }
            if (file.size > 20 * 1024 * 1024) { reject('grande'); return; }
            const leitor = new FileReader();
            leitor.onerror = function () { reject('leitura'); };
            leitor.onload = function () {
                const data = String(leitor.result || '');
                if (file.type === 'image/gif' && data.length <= LIMITES.imagem) { resolve(data); return; }
                const img = new Image();
                img.onerror = function () { reject('invalida'); };
                img.onload = function () {
                    const max = 1600;
                    let w = img.width;
                    let h = img.height;
                    if (w > max || h > max) {
                        const fator = Math.min(max / w, max / h);
                        w = Math.max(1, Math.round(w * fator));
                        h = Math.max(1, Math.round(h * fator));
                    }
                    const cv = document.createElement('canvas');
                    cv.width = w;
                    cv.height = h;
                    const ctx = cv.getContext('2d');
                    if (!ctx) { reject('canvas'); return; }
                    let saida = '';
                    try {
                        ctx.drawImage(img, 0, 0, w, h);
                        saida = cv.toDataURL('image/webp', 0.86);
                    } catch (erro) { saida = ''; }
                    if (!saida || saida.indexOf('data:image/webp') !== 0) {
                        const cv2 = document.createElement('canvas');
                        cv2.width = w;
                        cv2.height = h;
                        const ctx2 = cv2.getContext('2d');
                        ctx2.fillStyle = '#ffffff';
                        ctx2.fillRect(0, 0, w, h);
                        ctx2.drawImage(img, 0, 0, w, h);
                        saida = cv2.toDataURL('image/jpeg', 0.86);
                        if (saida.length > LIMITES.imagem) saida = cv2.toDataURL('image/jpeg', 0.7);
                    }
                    if (!saida || saida.length > LIMITES.imagem) { reject('grande'); return; }
                    resolve(saida);
                };
                img.src = data;
            };
            leitor.readAsDataURL(file);
        });
    }

    function aplicarImagem(id, src, nomeArquivo, lado, atorId, slotAtor) {
        const b = acharBloco(id);
        if (!b) return;
        const alvoAtor = atorId || null;
        const cAtor = camposImagemAtor(slotAtor);
        imagemAlvoAtor = null;
        imagemAlvoAtorSlot = 1;
        registrar(function () {
            if (alvoAtor && b.tipo === 'atores' && Array.isArray(b.itens)) {
                const item = b.itens.find(function (it) { return it.id === alvoAtor; });
                if (item) {
                    item[cAtor.imagem] = src;
                    if (!item[cAtor.legenda]) {
                        item[cAtor.legenda] = texto(String(nomeArquivo || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '), 200);
                    }
                }
            } else if (lado) {
                b.imgLadoSrc = src;
                if (!b.imgLadoAlt) b.imgLadoAlt = texto(String(nomeArquivo || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '), 200);
            } else {
                b.src = src;
                if (!b.alt) b.alt = texto(String(nomeArquivo || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' '), 200);
            }
            selecao = { tipo: 'bloco', id: id };
        });
        // A jornada sempre tem lightbox; não faz a pergunta de "imagem pequena".
        if (alvoAtor && b.tipo === 'atores') return;
        if (lado) perguntarImagemPequenaLado(id);
        else perguntarImagemPequena(id);
    }

    function perguntarImagemPequena(id) {
        const b = acharBloco(id);
        if (!b || !b.src) return;
        abrirModal({
            titulo: 'A imagem é pequena?',
            texto: 'Escolha “Sim” para exibir a imagem em tamanho reduzido, com o texto “Clique para ampliar a imagem” embaixo dela. A largura pode ser ajustada depois no painel de propriedades.',
            ok: 'Sim, imagem pequena',
            cancelar: 'Não, tamanho normal'
        }).then(function (res) {
            if (res) {
                definirImagemPequena(id, true);
                return;
            }
            const atual = acharBloco(id);
            if (atual && atual.pequena) definirImagemPequena(id, false);
        });
    }

    function temLado(b) {
        return b.textoLadoAtivo === true || b.imgLadoAtivo === true;
    }

    function aplicarModoPequena(b, valor) {
        const padrao = temLado(b) ? 50 : 100;
        const eraPequena = b.pequena === true;
        b.pequena = !!valor;
        if (b.pequena) {
            if (b.largura >= padrao) b.largura = 40;
        } else if (eraPequena && b.largura === 40) {
            b.largura = padrao;
        }
    }

    function aplicarModoPequenaLado(b, valor) {
        const eraPequena = b.imgLadoPequena === true;
        b.imgLadoPequena = !!valor;
        if (b.imgLadoPequena) {
            if (b.imgLadoLargura >= 100) b.imgLadoLargura = 40;
        } else if (eraPequena && b.imgLadoLargura === 40) {
            b.imgLadoLargura = 100;
        }
    }

    function aplicarLado(b, tipo, valor) {
        const era = temLado(b);
        if (valor) {
            b.textoLadoAtivo = tipo === 'texto';
            b.imgLadoAtivo = tipo === 'imagem';
            if (b.largura > 70) b.largura = b.pequena ? 40 : 50;
        } else if (era) {
            b.textoLadoAtivo = false;
            b.imgLadoAtivo = false;
            if (!b.pequena && b.largura === 50) b.largura = 100;
        }
    }

    function aplicarTextoLado(b, valor) { aplicarLado(b, 'texto', valor); }
    function aplicarImagemLado(b, valor) { aplicarLado(b, 'imagem', valor); }

    function definirImagemPequena(id, valor) {
        const b = acharBloco(id);
        if (!b) return;
        registrar(function () {
            aplicarModoPequena(b, valor);
            selecao = { tipo: 'bloco', id: id };
        });
        if (b.pequena) toast('Imagem pequena: use “Largura” no painel para ajustar o tamanho.', 'ok', 5000);
    }

    function perguntarImagemPequenaLado(id) {
        const b = acharBloco(id);
        if (!b || !b.imgLadoSrc) return;
        abrirModal({
            titulo: 'A imagem ao lado é pequena?',
            texto: 'Escolha “Sim” para exibir a segunda imagem reduzida (40% da coluna da direita), com “Clique para ampliar a imagem” embaixo dela. Depois é só ajustar a largura no painel de propriedades.',
            ok: 'Sim, imagem pequena',
            cancelar: 'Não, tamanho normal'
        }).then(function (res) {
            if (res) {
                definirImagemPequenaLado(id, true);
                return;
            }
            const atual = acharBloco(id);
            if (atual && atual.imgLadoPequena) definirImagemPequenaLado(id, false);
        });
    }

    function definirImagemPequenaLado(id, valor) {
        const b = acharBloco(id);
        if (!b) return;
        registrar(function () {
            aplicarModoPequenaLado(b, valor);
            selecao = { tipo: 'bloco', id: id };
        });
        if (b.imgLadoPequena) toast('Segunda imagem pequena: use “Largura da segunda imagem” no painel para ajustar.', 'ok', 5000);
    }

    function sincronizarCampoAtivo() {
        if (!campoAtivo || !document.body.contains(campoAtivo)) return;
        aoEditarCampo(campoAtivo);
    }

    function selecaoDentro(el) {
        const sel = window.getSelection();
        if (!el || !sel || !sel.rangeCount) return false;
        return el.contains(sel.getRangeAt(0).commonAncestorContainer);
    }

    function salvarSelecaoFmt() {
        if (!campoAtivo || !selecaoDentro(campoAtivo)) return;
        fmtRange = window.getSelection().getRangeAt(0).cloneRange();
        fmtCampo = campoAtivo;
    }

    function nomeFonteDaFamilia(canon) {
        const nomes = Object.keys(FONTES);
        for (let i = 0; i < nomes.length; i++) {
            if (FONTES[nomes[i]].stack === canon) return nomes[i];
        }
        return '';
    }

    function sincronizarFmtbar() {
        if (!refs.fmtbar || !campoAtivo) return;
        const seletorFonte = refs.fmtbar.querySelector('[data-fmt-fonte]');
        const seletorCor = refs.fmtbar.querySelector('[data-fmt-cor]');
        if (!seletorFonte && !seletorCor) return;
        const sel = window.getSelection();
        const dentro = !!(sel && sel.anchorNode && campoAtivo.contains(sel.anchorNode));
        let familia = '';
        let corAtual = '';
        if (dentro) {
            try { familia = document.queryCommandValue('fontName') || ''; } catch (e) { familia = ''; }
            try { corAtual = corCss(document.queryCommandValue('foreColor')); } catch (e) { corAtual = ''; }
            if (!corAtual) {
                const no = sel.anchorNode;
                const alvo = no && (no.nodeType === 1 ? no : no.parentElement);
                if (alvo) corAtual = corCss(getComputedStyle(alvo).color);
            }
        }
        if (seletorFonte) {
            const canon = familiaFontePermitida(familia);
            seletorFonte.value = canon ? nomeFonteDaFamilia(canon) : '';
        }
        if (seletorCor && corAtual) seletorCor.value = corAtual;
        const btnLink = refs.fmtbar.querySelector('[data-cmd="createLink"]');
        const btnBotao = refs.fmtbar.querySelector('[data-cmd="createBotao"]');
        const btnAparencia = refs.fmtbar.querySelector('[data-cmd="botaoAparencia"]');
        const linkAtual = dentro ? (linksNaSelecao(campoAtivo)[0] || null) : null;
        const linkEhBotao = !!(linkAtual && linkAtual.classList.contains('richtext-btn'));
        if (btnBotao) {
            btnBotao.textContent = linkEhBotao ? 'Editar botão' : 'Botão';
            btnBotao.title = linkEhBotao ? 'Editar o texto e o endereço do botão' : 'Inserir botão com link';
        }
        if (btnAparencia) {
            btnAparencia.hidden = !linkEhBotao;
            btnAparencia.title = 'Editar fundo, formato, tamanho e cores do botão';
        }
        if (btnLink) {
            const linkComum = !!(linkAtual && !linkEhBotao);
            btnLink.textContent = linkComum ? 'Editar link' : '🔗';
            btnLink.title = linkComum ? 'Editar o texto e o endereço do link' : 'Inserir link';
        }
    }

    function aplicarComStyle(cmd, valor) {
        const el = campoAtivo;
        if (!el) return;
        el.focus();
        if (!selecaoDentro(el) && fmtCampo === el && fmtRange) {
            const sel = window.getSelection();
            if (sel) {
                sel.removeAllRanges();
                sel.addRange(fmtRange);
            }
        }
        try { document.execCommand('styleWithCSS', false, true); } catch (e) {}
        try { document.execCommand(cmd, false, valor); } catch (e) {}
        try { document.execCommand('styleWithCSS', false, false); } catch (e) {}
        sincronizarCampoAtivo();
        salvarSelecaoFmt();
        sincronizarFmtbar();
    }

    function aplicarFonteTexto(nome) {
        let familia = '';
        if (nome && FONTES[nome]) {
            familia = FONTES[nome].stack;
        } else {
            const pg = paginaAtual();
            familia = FONTES[fonteValida(pg && pg.tema ? pg.tema.fonte : 'Open Sans')].stack;
        }
        const primeira = familia.split(',')[0].replace(/["']/g, '').trim();
        aplicarComStyle('fontName', primeira);
    }

    function linksNaSelecao(el) {
        const sel = window.getSelection();
        const achados = [];
        if (!el || !sel || !sel.rangeCount) return achados;
        let range = sel.getRangeAt(0).cloneRange();
        if (range.collapsed && !selecaoDentro(el) && fmtCampo === el && fmtRange) {
            range = fmtRange.cloneRange();
        }
        function adicionar(link) {
            if (link && link.tagName === 'A' && link.getAttribute('href') && el.contains(link) && achados.indexOf(link) < 0) {
                achados.push(link);
            }
        }
        function linkDoNo(no) {
            const alvo = no && no.nodeType === 1 ? no : (no ? no.parentElement : null);
            return alvo && alvo.closest ? alvo.closest('a[href]') : null;
        }
        adicionar(linkDoNo(range.startContainer));
        adicionar(linkDoNo(range.endContainer));
        if (!range.collapsed) {
            const todos = el.querySelectorAll('a[href]');
            for (let i = 0; i < todos.length; i++) {
                try {
                    if (range.intersectsNode(todos[i])) adicionar(todos[i]);
                } catch (e) {}
            }
        }
        return achados;
    }

    function colorirLinks(links, cor) {
        links.forEach(function (link) {
            if (document.body.contains(link)) link.style.color = cor;
        });
    }

    function aplicarCorTexto(valor) {
        const c = corCss(valor);
        if (!c) return;
        const links = campoAtivo ? linksNaSelecao(campoAtivo) : [];
        aplicarComStyle('foreColor', c);
        colorirLinks(links, c);
        sincronizarCampoAtivo();
        salvarSelecaoFmt();
    }

    const FORMATOS_BOTAO_INLINE = [
        { v: 'quadrado', l: 'Quadrado', raio: '0px' },
        { v: 'arredondado', l: 'Arredondado', raio: '8px' },
        { v: 'pilula', l: 'Pílula', raio: '999px' }
    ];

    const TAMANHOS_BOTAO_INLINE = {
        pequeno: { padding: '6px 12px', fontSize: '13px' },
        medio: { padding: '10px 20px', fontSize: '14px' },
        grande: { padding: '13px 26px', fontSize: '16px' }
    };

    // Lê o que está visível no botão para abrir o editor já preenchido.
    function lerAparenciaBotao(ancora) {
        const pg = paginaAtual();
        const tema = pg && pg.tema ? pg.tema.primaria : '#2563eb';
        const visual = getComputedStyle(ancora);
        const inline = ancora.style;
        const propsInline = ['background-color', 'border-radius', 'padding', 'font-size', 'font-weight'];
        const temAparencia = propsInline.some(function (prop) {
            return !!String(inline.getPropertyValue(prop) || '').trim();
        });
        const raio = parseFloat(visual.borderTopLeftRadius || visual.borderRadius || '8');
        const padEsq = parseFloat(visual.paddingLeft || '20');
        return {
            padrao: !temAparencia,
            fundo: corCss(visual.backgroundColor) || tema,
            texto: corCss(visual.color) || '#ffffff',
            formato: !isFinite(raio) || raio <= 1 ? 'quadrado' : (raio >= 100 ? 'pilula' : 'arredondado'),
            tamanho: !isFinite(padEsq) || padEsq <= 14 ? 'pequeno' : (padEsq <= 23 ? 'medio' : 'grande')
        };
    }

    function raioDoFormatoBotao(formato) {
        const achado = FORMATOS_BOTAO_INLINE.find(function (item) { return item.v === formato; });
        return achado ? achado.raio : '8px';
    }

    function aparenciaDoFormularioBotao() {
        const usarTema = !!(refs.btnUsarTema && refs.btnUsarTema.checked);
        const formato = refs.btnFormato ? refs.btnFormato.value : 'arredondado';
        const tamanho = refs.btnTamanho ? refs.btnTamanho.value : 'medio';
        return {
            padrao: usarTema,
            fundo: corCss(refs.btnFundo ? refs.btnFundo.value : '') || '#2563eb',
            texto: corCss(refs.btnTextoCor ? refs.btnTextoCor.value : '') || '#ffffff',
            formato: FORMATOS_BOTAO_INLINE.some(function (item) { return item.v === formato; }) ? formato : 'arredondado',
            tamanho: TAMANHOS_BOTAO_INLINE[tamanho] ? tamanho : 'medio'
        };
    }

    function atualizarPreviewAparenciaBotao() {
        if (!refs.btnPreview) return;
        const ap = aparenciaDoFormularioBotao();
        const tamanho = TAMANHOS_BOTAO_INLINE[ap.tamanho];
        refs.btnPreview.textContent = aparenciaAncora
            ? String(aparenciaAncora.textContent || 'Texto do botão').replace(/\s+/g, ' ').trim() || 'Texto do botão'
            : 'Texto do botão';
        refs.btnPreview.style.backgroundColor = ap.fundo;
        refs.btnPreview.style.color = ap.texto;
        refs.btnPreview.style.borderRadius = raioDoFormatoBotao(ap.formato);
        refs.btnPreview.style.padding = tamanho.padding;
        refs.btnPreview.style.fontSize = tamanho.fontSize;
    }

    function sincronizarFormularioAparenciaBotao() {
        const usarTema = !!(refs.btnUsarTema && refs.btnUsarTema.checked);
        [refs.btnFundo, refs.btnTextoCor, refs.btnFormato, refs.btnTamanho].forEach(function (controle) {
            if (controle) controle.disabled = usarTema;
        });
        atualizarPreviewAparenciaBotao();
    }

    function fecharAparenciaBotao() {
        if (refs.btnModal) refs.btnModal.classList.remove('apb-aberto');
        aparenciaCampo = null;
        aparenciaAncora = null;
    }

    function abrirAparenciaBotao(campo, ancora) {
        if (!refs.btnModal || !ancora || ancora.tagName !== 'A') return;
        aparenciaCampo = campo || null;
        aparenciaAncora = ancora;
        const ap = lerAparenciaBotao(ancora);
        if (refs.btnUsarTema) refs.btnUsarTema.checked = ap.padrao;
        if (refs.btnFundo) refs.btnFundo.value = ap.fundo;
        if (refs.btnTextoCor) refs.btnTextoCor.value = ap.texto;
        if (refs.btnFormato) refs.btnFormato.value = ap.formato;
        if (refs.btnTamanho) refs.btnTamanho.value = ap.tamanho;
        sincronizarFormularioAparenciaBotao();
        refs.btnModal.classList.add('apb-aberto');
        setTimeout(function () {
            if (refs.btnUsarTema) refs.btnUsarTema.focus();
        }, 30);
    }

    function aplicarAparenciaBotao() {
        const ancora = aparenciaAncora;
        const campo = aparenciaCampo && document.body.contains(aparenciaCampo)
            ? aparenciaCampo
            : (ancora && ancora.closest ? ancora.closest('[contenteditable="true"]') : null);
        if (!ancora || !document.body.contains(ancora) || !campo) {
            toast('O botão não está mais disponível. Selecione-o novamente no texto.', 'aviso');
            fecharAparenciaBotao();
            return;
        }
        const ap = aparenciaDoFormularioBotao();
        const tamanho = TAMANHOS_BOTAO_INLINE[ap.tamanho];
        flushEdicao();
        const antes = snapshot();
        PROPS_APARENCIA_BOTAO.forEach(function (prop) {
            ancora.style.removeProperty(prop);
        });
        if (!ap.padrao) {
            ancora.style.setProperty('background-color', ap.fundo);
            ancora.style.setProperty('color', ap.texto);
            ancora.style.setProperty('border-radius', raioDoFormatoBotao(ap.formato));
            ancora.style.setProperty('padding', tamanho.padding);
            ancora.style.setProperty('font-size', tamanho.fontSize);
        }
        if (!String(ancora.getAttribute('style') || '').trim()) ancora.removeAttribute('style');
        aoEditarCampo(campo);
        empurrarHistorico(antes);
        marcarSujo();
        fecharAparenciaBotao();
        renderTudo();
        toast(ap.padrao ? 'Botão voltou ao padrão do tema.' : 'Aparência do botão atualizada.', 'ok');
    }

    function pedirLink(el, intervalo, textoInicial, urlInicial, comoBotao, ancora) {
        const editando = !!(ancora && ancora.tagName === 'A');
        const ehBotao = editando ? ancora.classList.contains('richtext-btn') : !!comoBotao;
        abrirModal({
            titulo: editando ? (ehBotao ? 'Editar botão' : 'Editar link') : (comoBotao ? 'Inserir botão' : 'Inserir link'),
            texto: editando
                ? (ehBotao
                    ? 'Altere o texto e o endereço. Para mudar fundo, formato e cores, use “Aparência do botão” na barra de formatação ou no painel do bloco.'
                    : 'Altere o texto e o endereço. A aparência do link é mantida.')
                : (comoBotao
                    ? 'O texto abaixo é o que aparece dentro do botão. O endereço é para onde ele leva quem clicar.'
                    : 'O texto abaixo é o que aparece na página. O endereço é para onde o link leva quem clicar.'),
            input: true,
            input2: true,
            rotulo1: 'Texto exibido',
            rotulo2: 'Endereço (URL)',
            valor: textoInicial || '',
            valor2: urlInicial || 'https://',
            ok: editando ? 'Salvar' : (comoBotao ? 'Inserir botão' : 'Inserir')
        }).then(function (res) {
            if (!res) return;
            const rotulo = String(res.valor || '').replace(/\s+/g, ' ').trim().slice(0, 300);
            const url = urlSegura(res.valor2);
            if (!url) {
                if (res.valor2) toast('Endereço inválido. Use http://, https://, mailto:, tel: ou #âncora.', 'erro');
                pedirLink(el, intervalo, rotulo, res.valor2, comoBotao, ancora);
                return;
            }
            if (!rotulo) {
                toast('Informe o texto que vai aparecer no link.', 'erro');
                pedirLink(el, intervalo, '', res.valor2, comoBotao, ancora);
                return;
            }
            el.focus();
            if (editando) {
                if (!document.body.contains(ancora)) {
                    toast('O link não está mais disponível. Edite o texto novamente.', 'aviso');
                    return;
                }
                ancora.setAttribute('href', url);
                ancora.textContent = rotulo;
                if (ancora.getAttribute('target') === '_blank') ancora.setAttribute('rel', 'noopener noreferrer');
                const fim = document.createRange();
                fim.setStartAfter(ancora);
                fim.collapse(true);
                const selEdit = window.getSelection();
                if (selEdit) {
                    selEdit.removeAllRanges();
                    selEdit.addRange(fim);
                }
                sincronizarCampoAtivo();
                sincronizarFmtbar();
                return;
            }
            let alvo = intervalo;
            if (!alvo) {
                alvo = document.createRange();
                alvo.selectNodeContents(el);
                alvo.collapse(false);
            }
            if (!alvo.collapsed) alvo.deleteContents();
            const novaAncora = document.createElement('a');
            novaAncora.setAttribute('href', url);
            if (comoBotao) novaAncora.setAttribute('class', 'richtext-btn');
            novaAncora.textContent = rotulo;
            alvo.insertNode(novaAncora);
            const depois = document.createRange();
            depois.setStartAfter(novaAncora);
            depois.collapse(true);
            const nova = window.getSelection();
            nova.removeAllRanges();
            nova.addRange(depois);
            sincronizarCampoAtivo();
        });
    }

    function editarLinkInline(el, ancora) {
        if (!el || !ancora || ancora.tagName !== 'A') return;
        const textoAtual = String(ancora.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        pedirLink(el, null, textoAtual, ancora.getAttribute('href') || '', ancora.classList.contains('richtext-btn'), ancora);
    }

    function aplicarComando(cmd) {
        const el = campoAtivo;
        if (!el) return;
        el.focus();
        if (cmd === 'h2' || cmd === 'h3' || cmd === 'p') {
            document.execCommand('formatBlock', false, cmd === 'p' ? 'P' : cmd.toUpperCase());
        } else if (cmd === 'botaoAparencia') {
            const links = linksNaSelecao(el);
            const alvo = links.find(function (link) {
                return link.classList.contains('richtext-btn');
            }) || el.querySelector('a.richtext-btn[href]');
            if (!alvo) {
                toast('Posicione o cursor dentro de um botão do texto para editar a aparência.', 'aviso');
                return;
            }
            salvarSelecaoFmt();
            abrirAparenciaBotao(el, alvo);
            return;
        } else if (cmd === 'createLink' || cmd === 'createBotao') {
            const selecaoSalva = window.getSelection();
            const intervalo = selecaoSalva && selecaoSalva.rangeCount ? selecaoSalva.getRangeAt(0).cloneRange() : null;
            const textoSelecionado = intervalo ? String(intervalo.toString() || '').replace(/\s+/g, ' ').trim() : '';
            const links = linksNaSelecao(el);
            if (links.length === 1) {
                editarLinkInline(el, links[0]);
                return;
            }
            pedirLink(el, intervalo, textoSelecionado, 'https://', cmd === 'createBotao');
            return;
        } else {
            document.execCommand(cmd, false, null);
        }
        sincronizarCampoAtivo();
    }

    function aoColar(e) {
        const el = e.target && e.target.closest ? e.target.closest('[contenteditable="true"]') : null;
        if (!el || !refs.root || !refs.root.contains(el)) return;
        const html = e.clipboardData ? e.clipboardData.getData('text/html') : '';
        const plano = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
        e.preventDefault();
        if (el.dataset.singleLine) {
            document.execCommand('insertText', false, String(plano || '').replace(/\s+/g, ' ').slice(0, 600));
        } else if (html) {
            const limpo = sanitizarHTML(html);
            if (limpo) document.execCommand('insertHTML', false, limpo);
            else document.execCommand('insertText', false, plano);
        } else {
            document.execCommand('insertText', false, plano);
        }
    }


    function definirProp(prop, valor) {
        const pg = paginaAtual();
        if (!pg) return false;
        const b = blocoAtual();
        const s = (selecao.tipo === 'secao') ? secaoAtual() : null;
        const v = String(valor == null ? '' : valor);
        switch (prop) {
            case 'paginaNome': {
                const velho = pg.nome;
                pg.nome = texto(v, 120) || 'Sem título';
                if (pg.slug === slugify(velho)) pg.slug = slugify(pg.nome);
                const item = itemMenu(pg.id);
                if (item && item.texto === velho) item.texto = pg.nome;
                return true;
            }
            case 'paginaSlug': pg.slug = slugify(v); return true;
            case 'paginaSecoesExpandidas': pg.secoesExpandidas = v === 'sim'; return true;
            case 'seoTitulo': pg.seo.titulo = texto(v, 160); return true;
            case 'seoDescricao': pg.seo.descricao = texto(v, 320); return true;
            case 'menuAtivo':
                if (!estado.menu) estado.menu = menuPadrao(estado.paginas);
                estado.menu.ativo = !!valor;
                return true;
            case 'menuTitulo':
                if (!estado.menu) estado.menu = menuPadrao(estado.paginas);
                estado.menu.titulo = texto(v, 120);
                return true;
            case 'menuSecoesAtivo':
                if (!pg.menuSecoes) pg.menuSecoes = menuSecoesPadrao(pg);
                pg.menuSecoes.ativo = !!valor;
                return true;
            case 'menuSecoesForma':
            case 'menuSecoesAlinhamento':
            case 'menuSecoesGap':
            case 'menuSecoesEfeito':
            case 'menuSecoesBordaLargura':
            case 'menuSecoesRaio':
            case 'menuSecoesCoresAtivo':
            case 'menuSecoesFundo':
            case 'menuSecoesTexto':
            case 'menuSecoesBorda':
            case 'menuSecoesHoverFundo':
            case 'menuSecoesHoverTexto':
            case 'menuSecoesHoverBorda':
                if (!pg.menuSecoes) pg.menuSecoes = menuSecoesPadrao(pg);
                if (!pg.menuSecoes.estilo) pg.menuSecoes.estilo = estiloMenuSecoesPadrao(16);
                return aplicarPropEstiloMenuSecoes(pg.menuSecoes.estilo, prop.slice('menuSecoes'.length), valor, pg);
            case 'temaPrimaria': pg.tema.primaria = cor(v, pg.tema.primaria); return true;
            case 'temaFundo': pg.tema.fundo = cor(v, pg.tema.fundo); return true;
            case 'temaTexto': pg.tema.texto = cor(v, pg.tema.texto); return true;
            case 'temaFonte': pg.tema.fonte = fonteValida(v); return true;
            case 'temaLargura': pg.tema.largura = Math.min(1600, Math.max(640, parseInt(v, 10) || pg.tema.largura)); return true;
            default: break;
        }
        if (s) {
            switch (prop) {
                case 'secaoTitulo': {
                    const velho = s.titulo;
                    const velhoRotulo = rotuloSecaoPadrao(pg, s);
                    s.titulo = texto(v, 200);
                    sincronizarRotuloMenuSecao(pg, s, velho, velhoRotulo);
                    return true;
                }
                case 'secaoSubtitulo': s.subtitulo = texto(v, 400); return true;
                case 'secaoPreset': {
                    const novoPreset = PRESETS[v] ? v : s.preset;
                    s.preset = novoPreset;
                    if (!secaoAceitaFundoAvancado(s) && (s.fundoTipo === 'degrade' || s.fundoTipo === 'imagem')) {
                        s.fundoTipo = s.fundo ? 'cor' : '';
                    }
                    return true;
                }
                case 'secaoAlinhamento':
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    s.alinhamento = alinhamentoSecaoValido(v);
                    return true;
                case 'secaoTipoFundo': {
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    const tipo = TIPOS_FUNDO_SECAO.indexOf(v) >= 0 ? v : '';
                    s.fundoTipo = tipo;
                    // Voltar ao estilo da seção também descarta a cor sólida: sem isso,
                    // tipoFundoSecao() cairia no fallback e o seletor voltaria para "Cor sólida".
                    if (tipo === '') s.fundo = '';
                    if (tipo === 'cor' && !s.fundo) s.fundo = '#ffffff';
                    if (tipo === 'degrade') {
                        if (!s.gradienteCor1) s.gradienteCor1 = pg.tema.primaria;
                        if (!s.gradienteCor2) s.gradienteCor2 = '#0f172a';
                    }
                    return true;
                }
                case 'secaoGradienteCor1':
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    s.gradienteCor1 = cor(v, s.gradienteCor1 || '#2563eb');
                    return true;
                case 'secaoGradienteCor2':
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    s.gradienteCor2 = cor(v, s.gradienteCor2 || '#0f172a');
                    return true;
                case 'secaoGradienteAngulo': {
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    const angulo = parseInt(v, 10);
                    if (isFinite(angulo)) s.gradienteAngulo = Math.min(360, Math.max(0, angulo));
                    return true;
                }
                case 'secaoFundoImagemUrl': {
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    if (!String(v || '').trim()) { s.fundoImagem = ''; return true; }
                    const segura = urlImagemSegura(v);
                    if (segura) s.fundoImagem = segura;
                    return !!segura;
                }
                case 'secaoFundoImagemSobreposicao': {
                    if (!secaoAceitaFundoAvancado(s)) return false;
                    const sobre = parseInt(v, 10);
                    if (isFinite(sobre)) s.fundoImagemSobreposicao = Math.min(85, Math.max(0, sobre));
                    return true;
                }
                case 'secaoFundoAtivo':
                    if (valor) {
                        s.fundoTipo = 'cor';
                        if (!s.fundo) s.fundo = '#ffffff';
                    } else {
                        s.fundoTipo = '';
                        s.fundo = '';
                    }
                    return true;
                case 'secaoFundo':
                    s.fundo = cor(v, s.fundo || '#ffffff');
                    return true;
                case 'secaoAncora': {
                    const base = slugify(v);
                    s.ancora = base === 'pagina' ? '' : ancoraUnica(pg, base, s.id);
                    return true;
                }
                default: break;
            }
        }
        if (!b) return false;
        switch (prop) {
            case 'blocoTexto': b.texto = texto(v, 600); return true;
            case 'blocoAutor': b.autor = texto(v, 160); return true;
            case 'blocoAlt': b.alt = texto(v, 300); return true;
            case 'blocoLegenda': b.legenda = texto(v, 300); return true;
            case 'blocoNivel': b.nivel = ['h2', 'h3', 'h4'].indexOf(v) >= 0 ? v : b.nivel; return true;
            case 'blocoAlinhamento': b.alinhamento = ['left', 'center', 'right'].indexOf(v) >= 0 ? v : b.alinhamento; return true;
            case 'blocoEstilo': b.estilo = v === 'link' ? 'link' : 'botao'; return true;
            case 'blocoBtnTamanho':
                b.btnTamanho = tamanhoBotaoLink(v);
                return true;
            case 'blocoBtnCorAtivo':
                if (valor) {
                    if (!b.btnFundo) b.btnFundo = pg.tema.primaria;
                    if (!b.btnTexto) b.btnTexto = '#ffffff';
                } else {
                    b.btnFundo = '';
                    b.btnTexto = '';
                }
                return true;
            case 'blocoBtnFundo':
                if (b.btnFundo) b.btnFundo = cor(v, b.btnFundo);
                return true;
            case 'blocoBtnTexto':
                if (b.btnTexto) b.btnTexto = cor(v, b.btnTexto);
                return true;
            case 'blocoCitacaoFundoAtivo':
                if (valor) {
                    b.fundoAtivo = true;
                    if (!b.fundo) b.fundo = clarearCor(pg.tema.primaria, 0.9);
                } else {
                    b.fundoAtivo = false;
                    b.fundo = '';
                }
                return true;
            case 'blocoCitacaoFundo':
                if (b.fundoAtivo) b.fundo = cor(v, b.fundo || '#eef2ff');
                return true;
            case 'blocoNovaAba': b.novaAba = !!valor; return true;
            case 'blocoAltura': b.altura = Math.min(200, Math.max(8, parseInt(v, 10) || b.altura)); return true;
            case 'blocoEtapasCorAtivo':
                if (valor) {
                    b.corAtiva = true;
                    if (!b.cor) b.cor = pg.tema.primaria;
                } else {
                    b.corAtiva = false;
                    b.cor = '';
                }
                return true;
            case 'blocoEtapasCor':
                if (b.corAtiva) b.cor = cor(v, b.cor || pg.tema.primaria);
                return true;
            case 'blocoEtapasAltura':
                b.altura = Math.min(240, Math.max(20, parseInt(v, 10) || b.altura));
                return true;
            case 'blocoEtapasLarguraItem':
                b.larguraEtapa = Math.min(320, Math.max(120, parseInt(v, 10) || b.larguraEtapa));
                return true;
            case 'blocoEtapasLargura':
                b.largura = Math.min(100, Math.max(25, parseInt(v, 10) || b.largura));
                return true;
            case 'blocoImagemLargura': {
                const maxLargura = temLado(b) ? 70 : 100;
                b.largura = Math.min(maxLargura, Math.max(15, parseInt(v, 10) || b.largura));
                return true;
            }
            case 'blocoImagemPequena':
                aplicarModoPequena(b, valor);
                return true;
            case 'blocoTextoLadoAtivo':
                if (b.tipo === 'link') {
                    b.textoLadoAtivo = !!valor;
                    return true;
                }
                aplicarTextoLado(b, valor);
                return true;
            case 'blocoImgLadoAtivo':
                aplicarImagemLado(b, valor);
                return true;
            case 'blocoImgLadoUrl': {
                if (!v.trim()) { b.imgLadoSrc = ''; return true; }
                const segura = urlImagemSegura(v);
                if (segura) b.imgLadoSrc = segura;
                return !!segura;
            }
            case 'blocoImgLadoAlt': b.imgLadoAlt = texto(v, 300); return true;
            case 'blocoImgLadoLegenda': b.imgLadoLegenda = texto(v, 300); return true;
            case 'blocoImgLadoPequena':
                aplicarModoPequenaLado(b, valor);
                return true;
            case 'blocoImgLadoLargura':
                b.imgLadoLargura = Math.min(100, Math.max(15, parseInt(v, 10) || b.imgLadoLargura));
                return true;
            case 'blocoImgLadoAmpliavel': b.imgLadoAmpliavel = !!valor; return true;
            case 'blocoImagemUrl': {
                if (!v.trim()) { b.src = ''; return true; }
                const segura = urlImagemSegura(v);
                if (segura) b.src = segura;
                return !!segura;
            }
            case 'blocoVideoUrl': {
                if (!v.trim()) { b.url = ''; return true; }
                const segura = urlVideoSegura(v);
                if (segura) b.url = segura;
                return !!segura;
            }
            case 'blocoVideoLargura':
                b.largura = Math.min(100, Math.max(25, parseInt(v, 10) || b.largura));
                return true;
            case 'blocoHref': {
                if (!v.trim()) { b.href = ''; return true; }
                const segura = urlSegura(v);
                if (segura) b.href = segura;
                return !!segura;
            }
            default: return false;
        }
    }

    function agendarCanvas() {
        clearTimeout(timerCanvas);
        timerCanvas = setTimeout(function () {
            if (!aberto || !refs.canvasWrap) return;
            const ativo = document.activeElement;
            if (campoAtivo && ativo && refs.canvas && refs.canvas.contains(ativo)) return;
            const y = refs.canvasWrap.scrollTop;
            renderCanvas();
            refs.canvasWrap.scrollTop = y;
        }, 130);
    }

    function aoPropriedade(el) {
        const prop = el.dataset.apbProp;
        if (!prop) return;
        if (antesInsp === null) antesInsp = snapshot();
        const valor = el.type === 'checkbox' ? el.checked : el.value;
        const aplicou = definirProp(prop, valor);
        const pg = paginaAtual();
        if (pg) pg.atualizadoEm = agora();
        if (prop === 'paginaNome' || prop === 'paginaSlug') {
            renderPageSelect();
            renderPagesList();
        }
        if (prop === 'paginaNome' && refs.inspector) {
            const item = itemMenu(pg.id);
            const inp = refs.inspector.querySelector('[data-apb-menu-texto="' + pg.id + '"]');
            if (inp && item) inp.value = item.texto || pg.nome;
        }
        if (aplicou) {
            if (prop.indexOf('secao') === 0) renderSectionsList();
            if (prop === 'blocoImagemPequena' || prop === 'blocoTextoLadoAtivo' || prop === 'blocoImgLadoAtivo' || prop === 'secaoFundoAtivo' || prop === 'secaoPreset' || prop === 'secaoTipoFundo' || prop === 'blocoEstilo' || prop === 'blocoBtnCorAtivo' || prop === 'blocoEtapasCorAtivo' || prop === 'blocoCitacaoFundoAtivo' || prop === 'menuSecoesCoresAtivo') renderInspector();
            marcarSujo();
            agendarCanvas();
        }
    }

    function aoMenuTexto(el) {
        const item = itemMenu(el.dataset.apbMenuTexto);
        if (!item) return;
        if (antesInsp === null) antesInsp = snapshot();
        item.texto = texto(el.value, 120);
        marcarSujo();
        agendarCanvas();
    }

    function aoMenuSecaoTexto(el) {
        const pg = paginaAtual();
        if (!pg) return;
        const item = itemMenuSecao(pg, el.dataset.apbMsTexto);
        if (!item) return;
        if (antesInsp === null) antesInsp = snapshot();
        item.texto = texto(el.value, 120);
        marcarSujo();
        agendarCanvas();
    }

    function aoEtapaCampo(el) {
        const b = blocoAtual();
        if (!b || b.tipo !== 'etapas' || !Array.isArray(b.itens)) return;
        const item = b.itens.find(function (it) { return it.id === el.dataset.apbEtapaId; });
        if (!item) return;
        const campo = el.dataset.apbEtapaCampo;
        const limites = { titulo: 120, descricao: 500, textoLink: 80 };
        if (campo !== 'url' && !Object.prototype.hasOwnProperty.call(limites, campo)) return;
        if (antesInsp === null) antesInsp = snapshot();
        if (campo === 'url') {
            if (!el.value.trim()) item.url = '';
            else {
                const segura = urlSegura(el.value);
                if (segura) item.url = segura;
            }
        } else {
            item[campo] = texto(el.value, limites[campo]);
        }
        marcarSujo();
        agendarCanvas();
    }

    function acaoEtapa(acao, id) {
        const b = blocoAtual();
        if (!b || b.tipo !== 'etapas') return;
        if (!Array.isArray(b.itens)) b.itens = [];
        const itens = b.itens;
        if (acao === 'add') {
            if (itens.length >= LIMITES.itensEtapas) {
                toast('Limite de ' + LIMITES.itensEtapas + ' etapas atingido.', 'aviso');
                return;
            }
            registrar(function () {
                itens.push({ id: uid('et'), titulo: 'Nova etapa', descricao: '', url: '', textoLink: '' });
            });
            return;
        }
        const i = itens.findIndex(function (it) { return it.id === id; });
        if (i < 0) return;
        if (acao === 'del') {
            registrar(function () { itens.splice(i, 1); });
            return;
        }
        const j = i + (acao === 'up' ? -1 : 1);
        if (j < 0 || j >= itens.length) return;
        registrar(function () {
            const tmp = itens[i];
            itens[i] = itens[j];
            itens[j] = tmp;
        });
    }

    function aoAtorCampo(el) {
        const b = blocoAtual();
        if (!b || b.tipo !== 'atores' || !Array.isArray(b.itens)) return;
        const item = b.itens.find(function (it) { return it.id === el.dataset.apbAtorId; });
        if (!item) return;
        const campo = el.dataset.apbAtorCampo;
        const campoEfetivo = campoAtorEfetivo(campo, el.dataset.apbAtorSlot);
        const limites = { titulo: 120, descricao: 600, legenda: 300, textoLink: 80 };
        if (!Object.prototype.hasOwnProperty.call(limites, campo) && campo !== 'url' && campo !== 'imagem' && campo !== 'cor') return;
        if (antesInsp === null) antesInsp = snapshot();
        if (campo === 'url') {
            if (!el.value.trim()) item.url = '';
            else {
                const segura = urlSegura(el.value);
                if (segura) item.url = segura;
            }
        } else if (campo === 'imagem') {
            item[campoEfetivo] = urlImagemSegura(el.value);
        } else if (campo === 'cor') {
            item.cor = cor(el.value, '');
        } else {
            item[campoEfetivo] = texto(el.value, limites[campo]);
        }
        marcarSujo();
        agendarCanvas();
    }

    function acaoAtor(acao, id, slot) {
        const b = blocoAtual();
        if (!b || b.tipo !== 'atores') return;
        if (!Array.isArray(b.itens)) b.itens = [];
        const itens = b.itens;
        if (acao === 'add') {
            if (itens.length >= LIMITES.itensAtores) {
                toast('Limite de ' + LIMITES.itensAtores + ' atores atingido.', 'aviso');
                return;
            }
            registrar(function () {
                itens.push({
                    id: uid('at'), titulo: 'Novo ator', descricao: '', cor: '',
                    imagem: '', legenda: '', imagem2: '', legenda2: '', imagem3: '', legenda3: '',
                    url: '', textoLink: ''
                });
            });
            return;
        }
        const i = itens.findIndex(function (it) { return it.id === id; });
        if (i < 0) return;
        if (acao === 'del') {
            registrar(function () { itens.splice(i, 1); });
            return;
        }
        if (acao === 'cor-tema') {
            registrar(function () { itens[i].cor = ''; });
            return;
        }
        if (acao === 'img-del') {
            const c = camposImagemAtor(slot);
            registrar(function () { itens[i][c.imagem] = ''; });
            return;
        }
        const j = i + (acao === 'up' ? -1 : 1);
        if (j < 0 || j >= itens.length) return;
        registrar(function () {
            const tmp = itens[i];
            itens[i] = itens[j];
            itens[j] = tmp;
        });
    }

    function definirMenuSecaoVisivel(secaoId, visivel) {
        const pg = paginaAtual();
        if (!pg) return;
        const item = itemMenuSecao(pg, secaoId);
        if (!item) return;
        registrar(function () {
            item.visivel = !!visivel;
        });
    }

    function acaoMoverItemMenuSecao(secaoId, dir) {
        const pg = paginaAtual();
        if (!pg || !pg.menuSecoes || !Array.isArray(pg.menuSecoes.itens)) return;
        const itens = pg.menuSecoes.itens;
        const i = itens.findIndex(function (item) { return item.secaoId === secaoId; });
        const j = i + (dir === 'up' ? -1 : 1);
        if (i < 0 || j < 0 || j >= itens.length) return;
        registrar(function () {
            const tmp = itens[i];
            itens[i] = itens[j];
            itens[j] = tmp;
        });
    }

    function definirMenuVisivel(paginaId, visivel) {
        const item = itemMenu(paginaId);
        if (!item) return;
        registrar(function () {
            item.visivel = !!visivel;
        });
    }

    function acaoMoverItemMenu(paginaId, dir) {
        const itens = estado.menu && estado.menu.itens;
        if (!itens) return;
        const i = itens.findIndex(function (item) { return item.paginaId === paginaId; });
        const j = i + (dir === 'up' ? -1 : 1);
        if (i < 0 || j < 0 || j >= itens.length) return;
        registrar(function () {
            const tmp = itens[i];
            itens[i] = itens[j];
            itens[j] = tmp;
        });
    }

    function aplicarAcaoPagina(acao, preset) {
        if (acao === 'add-secao') acaoNovaSecao(preset || 'conteudo');
        else if (acao === 'dup') acaoDuplicarPagina();
        else if (acao === 'del') acaoExcluirPagina();
        else if (acao === 'exportar') exportarPaginaHTML(paginaAtual());
    }

    function aplicarAcaoSecao(acao, idSec) {
        const sec = (idSec && paginaAtual() ? paginaAtual().secoes.find(function (s) { return s.id === idSec; }) : null) || secaoAtual();
        if (!sec) return;
        if (acao === 'up' || acao === 'down') acaoMoverSecao(sec.id, acao);
        else if (acao === 'dup') acaoDuplicarSecao(sec.id);
        else if (acao === 'del') acaoExcluirSecao(sec.id);
        else if (acao === 'add-texto') acaoAdicionarBloco('texto', sec.id);
        else if (acao === 'add-imagem') acaoAdicionarBloco('imagem', sec.id);
        else if (acao === 'add-link') acaoAdicionarBloco('link', sec.id);
        else if (acao === 'upload-fundo') escolherImagemFundoSecao(sec.id);
        else if (acao === 'remover-fundo-imagem') {
            registrar(function () {
                sec.fundoImagem = '';
                if (sec.fundoTipo === 'imagem') sec.fundoTipo = '';
            });
        }
    }

    function aplicarAcaoBloco(acao, idBloco) {
        const b = acharBloco(idBloco) || blocoAtual();
        if (!b) return;
        if (acao === 'up' || acao === 'down') acaoMoverBloco(b.id, acao);
        else if (acao === 'dup') acaoDuplicarBloco(b.id);
        else if (acao === 'del') acaoExcluirBloco(b.id);
        else if (acao === 'upload') escolherImagem(b.id);
        else if (acao === 'upload-lado') escolherImagem(b.id, true);
    }

    function esconderMenuExport() {
        if (!refs.exportMenu) return;
        refs.exportMenu.classList.remove('apb-aberto');
        if (refs.exportBtn) refs.exportBtn.setAttribute('aria-expanded', 'false');
    }

    function instalarEventos() {
        const $ = function (id) { return document.getElementById(id); };

        $('apbClose').addEventListener('click', fechar);
        $('apbPreview').addEventListener('click', alternarPrevia);
        $('apbSairPrevia').addEventListener('click', function () {
            sairDaPrevia();
            devolverFocoPrevia();
        });
        refs.previewLargura.addEventListener('change', function () {
            previaLargura = this.value;
            aplicarLarguraPrevia();
        });
        refs.previewExpandir.addEventListener('click', alternarExpandirPrevia);
        refs.previewFrame.addEventListener('load', instalarPontePrevia);
        refs.undo.addEventListener('click', function () { flushEdicao(); flushInsp(); desfazer(); });
        refs.redo.addEventListener('click', function () { flushEdicao(); flushInsp(); refazer(); });

        $('apbHelp').addEventListener('click', function () {
            abrirModal({
                titulo: 'Como usar o construtor',
                texto: 'Crie páginas no menu da esquerda, adicione seções e blocos, e clique em qualquer texto da página para editá-lo. Use Ctrl+S para salvar neste navegador, Ctrl+Z/Ctrl+Y para desfazer e refazer. Ao terminar, use Exportar → Página atual para gerar um HTML seguro, ou Projeto (JSON) para guardar um backup.',
                ok: 'Entendi',
                ocultarCancelar: true
            });
        });

        refs.exportBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            const abrirMenu = !refs.exportMenu.classList.contains('apb-aberto');
            refs.exportMenu.classList.toggle('apb-aberto', abrirMenu);
            refs.exportBtn.setAttribute('aria-expanded', abrirMenu ? 'true' : 'false');
        });
        refs.exportMenu.addEventListener('click', function (e) {
            const btn = e.target.closest('[data-apb-export]');
            if (!btn) return;
            esconderMenuExport();
            const tipo = btn.dataset.apbExport;
            if (tipo === 'pagina') exportarPaginaHTML(paginaAtual());
            else if (tipo === 'site') exportarSiteZIP();
            else if (tipo === 'json') exportarProjetoJSON();
            else if (tipo === 'importar') abrirImportacaoJSON();
        });
        document.addEventListener('click', function (e) {
            if (refs.exportMenu && !refs.exportMenu.contains(e.target) && e.target !== refs.exportBtn) esconderMenuExport();
        });

        refs.pageSelect.addEventListener('change', function () { acaoIrParaPagina(refs.pageSelect.value); });
        $('apbNewPage').addEventListener('click', pedirNovaPagina);
        $('apbNewPageTop').addEventListener('click', pedirNovaPagina);
        $('apbAddSection').addEventListener('click', function () { acaoNovaSecao('conteudo'); });
        $('apbBackup').addEventListener('click', restaurarBackup);
        $('apbNovoProjeto').addEventListener('click', function () {
            confirmar('Começar um novo projeto?', 'Todas as páginas atuais serão substituídas por uma página vazia. Exporte o projeto em JSON antes se quiser guardar o que já foi feito.', 'Novo projeto', true).then(function (ok) {
                if (!ok) return;
                registrar(function () {
                    estado = estadoInicial();
                    selecao = { tipo: 'pagina', id: null };
                });
                toast('Novo projeto criado.', 'ok');
            });
        });
        $('apbToggleLeft').addEventListener('click', function () { refs.root.classList.toggle('apb-show-left'); });
        $('apbToggleRight').addEventListener('click', function () { refs.root.classList.toggle('apb-show-right'); });

        refs.canvasWrap.addEventListener('click', aoClicarCanvas);
        refs.canvasWrap.addEventListener('input', function (e) {
            const el = e.target.closest ? e.target.closest('[data-apb-field],[data-apb-sec-field]') : null;
            if (el) aoEditarCampo(el);
        });
        refs.canvasWrap.addEventListener('focusin', aoFocarCampo);
        refs.canvasWrap.addEventListener('focusout', function () {
            flushEdicao();
            setTimeout(function () {
                const ativo = document.activeElement;
                const dentro = ativo && refs.root.contains(ativo) && (ativo.closest && (ativo.closest('[contenteditable="true"]') || (refs.fmtbar && refs.fmtbar.contains(ativo))));
                if (!dentro) {
                    esconderFmtbar();
                    campoAtivo = null;
                }
            }, 0);
        });
        refs.canvasWrap.addEventListener('paste', aoColar);
        refs.canvasWrap.addEventListener('keydown', function (e) {
            const el = e.target.closest ? e.target.closest('[contenteditable="true"][data-single-line]') : null;
            if (el && e.key === 'Enter') {
                e.preventDefault();
                el.blur();
            }
        });
        refs.canvasWrap.addEventListener('scroll', function () {
            if (campoAtivo && refs.fmtbar.classList.contains('apb-visivel')) posicionarFmtbar(campoAtivo);
        });

        refs.fmtbar.addEventListener('mousedown', function (e) {
            const controle = e.target.closest ? e.target.closest('[data-fmt-fonte],[data-fmt-cor],.apb-fmt-cor') : null;
            if (controle) {
                salvarSelecaoFmt();
                return;
            }
            e.preventDefault();
        });
        refs.fmtbar.addEventListener('click', function (e) {
            const btn = e.target.closest('[data-cmd]');
            if (!btn) return;
            aplicarComando(btn.dataset.cmd);
        });
        refs.fmtbar.addEventListener('change', function (e) {
            const fonte = e.target.closest ? e.target.closest('[data-fmt-fonte]') : null;
            if (fonte) { aplicarFonteTexto(fonte.value); return; }
            const cor = e.target.closest ? e.target.closest('[data-fmt-cor]') : null;
            if (cor) aplicarCorTexto(cor.value);
        });
        document.addEventListener('selectionchange', function () {
            if (!campoAtivo || !refs.fmtbar || !refs.fmtbar.classList.contains('apb-visivel')) return;
            if (!selecaoDentro(campoAtivo)) return;
            sincronizarFmtbar();
        });

        refs.pagesList.addEventListener('click', aoClicarListaPaginas);
        refs.sectionsList.addEventListener('click', aoClicarListaSecoes);

        refs.inspector.addEventListener('focusin', function (e) {
            const alvo = e.target.closest ? e.target.closest('[data-apb-prop]') : null;
            const prop = alvo ? alvo.dataset.apbProp : '';
            const b = blocoAtual();
            imagemUrlSemSrcNoFoco = !!(prop === 'blocoImagemUrl' && b && !b.src);
            imagemLadoUrlSemSrcNoFoco = !!(prop === 'blocoImgLadoUrl' && b && !b.imgLadoSrc);
        });
        refs.inspector.addEventListener('input', function (e) {
            const el = e.target.closest ? e.target.closest('[data-apb-prop]') : null;
            if (el) {
                aoPropriedade(el);
                if (el.type === 'range') {
                    const out = el.parentNode ? el.parentNode.querySelector('output') : null;
                    if (out) {
                        const prop = el.dataset.apbProp;
                        const sufixos = {
                            blocoImagemLargura: '%',
                            blocoVideoLargura: '%',
                            blocoEtapasLargura: '%',
                            secaoFundoImagemSobreposicao: '%',
                            secaoGradienteAngulo: '°'
                        };
                        out.textContent = el.value + (sufixos[prop] || ' px');
                    }
                }
                return;
            }
            const ac = e.target.closest ? e.target.closest('[data-apb-ator-campo]') : null;
            if (ac) { aoAtorCampo(ac); return; }
            const ec = e.target.closest ? e.target.closest('[data-apb-etapa-campo]') : null;
            if (ec) { aoEtapaCampo(ec); return; }
            const mt = e.target.closest ? e.target.closest('[data-apb-menu-texto]') : null;
            if (mt) { aoMenuTexto(mt); return; }
            const mst = e.target.closest ? e.target.closest('[data-apb-ms-texto]') : null;
            if (mst) aoMenuSecaoTexto(mst);
        });
        refs.inspector.addEventListener('change', function (e) {
            const ac = e.target.closest ? e.target.closest('[data-apb-ator-campo]') : null;
            if (ac) {
                flushInsp();
                aoAtorCampo(ac);
                flushInsp();
                const b = blocoAtual();
                const item = b && Array.isArray(b.itens)
                    ? b.itens.find(function (it) { return it.id === ac.dataset.apbAtorId; })
                    : null;
                if (item) {
                    const campo = ac.dataset.apbAtorCampo;
                    const campoEfetivo = campoAtorEfetivo(campo, ac.dataset.apbAtorSlot);
                    if ((campo === 'url' || campo === 'imagem') && ac.value.trim() && !item[campoEfetivo]) {
                        toast(campo === 'imagem'
                            ? 'Endereço de imagem inválido ou muito grande.'
                            : 'Endereço inválido. Use http://, https://, mailto:, tel: ou #âncora.', 'erro');
                    }
                    if (campo === 'url' || campo === 'imagem') ac.value = item[campoEfetivo] || '';
                    renderCanvas();
                }
                return;
            }
            const ec = e.target.closest ? e.target.closest('[data-apb-etapa-campo]') : null;
            if (ec) {
                flushInsp();
                aoEtapaCampo(ec);
                flushInsp();
                const b = blocoAtual();
                const item = b && Array.isArray(b.itens)
                    ? b.itens.find(function (it) { return it.id === ec.dataset.apbEtapaId; })
                    : null;
                if (item) {
                    if (ec.dataset.apbEtapaCampo === 'url') {
                        if (ec.value.trim() && !item.url) {
                            toast('Endereço inválido. Use http://, https://, mailto:, tel: ou #âncora.', 'erro');
                        }
                        ec.value = item.url || '';
                    }
                    renderCanvas();
                }
                return;
            }
            const mt = e.target.closest ? e.target.closest('[data-apb-menu-texto]') : null;
            if (mt) {
                aoMenuTexto(mt);
                flushInsp();
                return;
            }
            const mst = e.target.closest ? e.target.closest('[data-apb-ms-texto]') : null;
            if (mst) {
                aoMenuSecaoTexto(mst);
                flushInsp();
                return;
            }
            const mv = e.target.closest ? e.target.closest('[data-apb-menu-visivel]') : null;
            if (mv) {
                flushInsp();
                definirMenuVisivel(mv.dataset.apbMenuVisivel, mv.checked);
                return;
            }
            const msv = e.target.closest ? e.target.closest('[data-apb-ms-visivel]') : null;
            if (msv) {
                flushInsp();
                definirMenuSecaoVisivel(msv.dataset.apbMsVisivel, msv.checked);
                return;
            }
            const el = e.target.closest ? e.target.closest('[data-apb-prop]') : null;
            if (!el) return;
            const prop = el.dataset.apbProp;
            flushInsp();
            const b = blocoAtual();
            if (prop === 'paginaSlug') {
                const pg = paginaAtual();
                pg.slug = slugUnico(pg.slug, pg.id);
                renderTudo();
                toast('Endereço da página: ' + pg.slug + '.html', 'ok');
            } else if (prop === 'blocoImagemUrl') {
                if (b) {
                    if (el.value.trim() && !b.src) toast('Endereço de imagem inválido ou muito grande.', 'erro');
                    el.value = b.src || '';
                }
                const devePerguntar = imagemUrlSemSrcNoFoco && b && b.src;
                imagemUrlSemSrcNoFoco = false;
                renderCanvas();
                if (devePerguntar) perguntarImagemPequena(b.id);
            } else if (prop === 'blocoImgLadoUrl') {
                if (b) {
                    if (el.value.trim() && !b.imgLadoSrc) toast('Endereço de imagem inválido ou muito grande.', 'erro');
                    el.value = b.imgLadoSrc || '';
                }
                const devePerguntar = imagemLadoUrlSemSrcNoFoco && b && b.imgLadoSrc;
                imagemLadoUrlSemSrcNoFoco = false;
                renderCanvas();
                if (devePerguntar) perguntarImagemPequenaLado(b.id);
            } else if (prop === 'secaoFundoImagemUrl') {
                const s = secaoAtual();
                if (s) {
                    if (el.value.trim() && !s.fundoImagem) toast('Endereço de imagem inválido ou muito grande.', 'erro');
                    el.value = /^data:/i.test(s.fundoImagem || '') ? '' : (s.fundoImagem || '');
                }
                renderCanvas();
                renderInspector();
            } else if (prop === 'blocoHref') {
                if (b) {
                    if (el.value.trim() && !b.href) toast('Endereço inválido. Use http://, https://, mailto:, tel: ou #âncora.', 'erro');
                    el.value = b.href || '';
                }
                renderCanvas();
            } else {
                renderCanvas();
            }
        });
        refs.inspector.addEventListener('click', function (e) {
            const aa = e.target.closest ? e.target.closest('[data-apb-ator-acao]') : null;
            if (aa) {
                e.preventDefault();
                flushInsp();
                acaoAtor(aa.dataset.apbAtorAcao, aa.dataset.apbAtorId, aa.dataset.apbAtorSlot);
                return;
            }
            const ai = e.target.closest ? e.target.closest('[data-apb-ator-imagem]') : null;
            if (ai) {
                e.preventDefault();
                flushInsp();
                const b = blocoAtual();
                if (b) escolherImagem(b.id, false, ai.dataset.apbAtorImagem, ai.dataset.apbAtorSlot);
                return;
            }
            const ea = e.target.closest('[data-apb-etapa-acao]');
            if (ea) {
                e.preventDefault();
                flushInsp();
                acaoEtapa(ea.dataset.apbEtapaAcao, ea.dataset.apbEtapaId);
                return;
            }
            const ma = e.target.closest('[data-apb-menu-acao]');
            if (ma) {
                e.preventDefault();
                acaoMoverItemMenu(ma.dataset.apbMenuPagina, ma.dataset.apbMenuAcao);
                return;
            }
            const msa = e.target.closest('[data-apb-ms-acao]');
            if (msa) {
                e.preventDefault();
                acaoMoverItemMenuSecao(msa.dataset.apbMsSecao, msa.dataset.apbMsAcao);
                return;
            }
            const swatch = e.target.closest('[data-apb-swatch-prop]');
            if (swatch) {
                flushEdicao();
                flushInsp();
                const antes = snapshot();
                definirProp(swatch.dataset.apbSwatchProp, swatch.dataset.apbSwatch);
                empurrarHistorico(antes);
                marcarSujo();
                renderTudo();
                return;
            }
            const pa = e.target.closest('[data-apb-page-action]');
            if (pa) { aplicarAcaoPagina(pa.dataset.apbPageAction, pa.dataset.preset); return; }
            const sa = e.target.closest('[data-apb-sec-action]');
            if (sa) { aplicarAcaoSecao(sa.dataset.apbSecAction); return; }
            const ba = e.target.closest('[data-apb-block-action]');
            if (ba) { aplicarAcaoBloco(ba.dataset.apbBlockAction); return; }
            const el = e.target.closest ? e.target.closest('[data-apb-editar-link]') : null;
            if (el) {
                e.preventDefault();
                const b = blocoAtual();
                const wrap = b && refs.canvas ? refs.canvas.querySelector('[data-apb-block="' + b.id + '"]') : null;
                const ancora = wrap ? wrap.querySelector('[contenteditable="true"] a[href]') : null;
                const campo = ancora && ancora.closest ? ancora.closest('[contenteditable="true"]') : null;
                if (campo && ancora) {
                    if (campoAtivo !== campo) {
                        flushEdicao();
                        campoAtivo = campo;
                        antesEdicao = snapshot();
                    }
                    campo.focus();
                    editarLinkInline(campo, ancora);
                } else {
                    toast('Não encontrei o link no texto deste bloco. Clique diretamente nele no canvas.', 'aviso');
                }
                return;
            }
            const btnAparenciaBloco = e.target.closest ? e.target.closest('[data-apb-aparencia-botao]') : null;
            if (btnAparenciaBloco) {
                e.preventDefault();
                const b = blocoAtual();
                const wrap = b && refs.canvas ? refs.canvas.querySelector('[data-apb-block="' + b.id + '"]') : null;
                const ancora = wrap ? wrap.querySelector('[contenteditable="true"] a.richtext-btn[href]') : null;
                const campo = ancora && ancora.closest ? ancora.closest('[contenteditable="true"]') : null;
                if (campo && ancora) {
                    campo.focus();
                    abrirAparenciaBotao(campo, ancora);
                } else {
                    toast('Não encontrei o botão no texto deste bloco. Clique diretamente nele no canvas.', 'aviso');
                }
                return;
            }
        });

        refs.modalOk.addEventListener('click', function () {
            fecharModal(valorDoModal());
        });
        refs.modalCancel.addEventListener('click', function () { fecharModal(null); });
        refs.modal.addEventListener('click', function (e) {
            if (e.target === refs.modal) fecharModal(null);
        });
        if (refs.btnUsarTema) {
            refs.btnUsarTema.addEventListener('change', sincronizarFormularioAparenciaBotao);
        }
        [refs.btnFundo, refs.btnTextoCor, refs.btnFormato, refs.btnTamanho].forEach(function (controle) {
            if (!controle) return;
            controle.addEventListener('input', atualizarPreviewAparenciaBotao);
            controle.addEventListener('change', atualizarPreviewAparenciaBotao);
        });
        if (refs.btnOk) refs.btnOk.addEventListener('click', aplicarAparenciaBotao);
        if (refs.btnCancel) refs.btnCancel.addEventListener('click', fecharAparenciaBotao);
        if (refs.btnModal) {
            refs.btnModal.addEventListener('click', function (e) {
                if (e.target === refs.btnModal) fecharAparenciaBotao();
            });
        }
        if (refs.lightboxFechar) refs.lightboxFechar.addEventListener('click', fecharLightbox);
        if (refs.lightbox) {
            refs.lightbox.addEventListener('click', function (e) {
                if (e.target === refs.lightbox) fecharLightbox();
            });
        }
        refs.modalInput.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (refs.modalField2 && !refs.modalField2.hidden) {
                refs.modalInput2.focus();
                refs.modalInput2.select();
                return;
            }
            fecharModal(valorDoModal());
        });
        refs.modalInput2.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); fecharModal(valorDoModal()); }
        });

        refs.imgInput.addEventListener('change', function () {
            const file = refs.imgInput.files && refs.imgInput.files[0];
            const alvo = imagemAlvoId;
            refs.imgInput.value = '';
            if (!file || !alvo) return;
            toast('Preparando imagem...', 'ok', 1500);
            processarImagem(file).then(function (src) {
                aplicarImagem(alvo, src, file.name, imagemAlvoLado, imagemAlvoAtor, imagemAlvoAtorSlot);
            }).catch(function (motivo) {
                const mensagens = {
                    formato: 'Formato não suportado. Use PNG, JPG, WEBP ou GIF.',
                    grande: 'A imagem é grande demais mesmo depois de reduzida. Use uma imagem menor que 4 MB.',
                    leitura: 'Não foi possível ler o arquivo.',
                    invalida: 'O arquivo parece não ser uma imagem válida.'
                };
                toast(mensagens[motivo] || 'Não foi possível usar esta imagem.', 'erro', 6000);
            });
        });

        refs.secImgInput.addEventListener('change', function () {
            const file = refs.secImgInput.files && refs.secImgInput.files[0];
            const alvo = imagemFundoSecaoId;
            refs.secImgInput.value = '';
            imagemFundoSecaoId = null;
            if (!file || !alvo) return;
            toast('Preparando imagem de fundo...', 'ok', 1500);
            processarImagem(file).then(function (src) {
                aplicarImagemFundoSecao(alvo, src);
            }).catch(function (motivo) {
                const mensagens = {
                    formato: 'Formato não suportado. Use PNG, JPG, WEBP ou GIF.',
                    grande: 'A imagem é grande demais mesmo depois de reduzida. Use uma imagem menor que 4 MB.',
                    leitura: 'Não foi possível ler o arquivo.',
                    invalida: 'O arquivo parece não ser uma imagem válida.'
                };
                toast(mensagens[motivo] || 'Não foi possível usar esta imagem.', 'erro', 6000);
            });
        });

        refs.jsonInput.addEventListener('change', function () {
            const file = refs.jsonInput.files && refs.jsonInput.files[0];
            refs.jsonInput.value = '';
            if (file) importarProjetoDeArquivo(file);
        });

        document.addEventListener('keydown', aoTeclarGlobal, true);
        window.addEventListener('resize', function () {
            if (campoAtivo && refs.fmtbar.classList.contains('apb-visivel')) posicionarFmtbar(campoAtivo);
        });
        window.addEventListener('beforeunload', function () {
            if (sujo) salvarLocal(true);
        });
    }

    function aoClicarCanvas(e) {
        if (!aberto) return;
        const t = e.target;
        const ampliar = t.closest ? t.closest('[data-apb-ampliar]') : null;
        if (ampliar) {
            e.preventDefault();
            e.stopPropagation();
            const blocoEl = ampliar.closest('[data-apb-block]');
            const b = blocoEl ? acharBloco(blocoEl.dataset.apbBlock) : null;
            if (b && b.src) abrirLightbox(b.src, b.alt);
            return;
        }
        const ampliarLado = t.closest ? t.closest('[data-apb-lado-ampliar]') : null;
        if (ampliarLado) {
            e.preventDefault();
            e.stopPropagation();
            const blocoEl = ampliarLado.closest('[data-apb-block]');
            const b = blocoEl ? acharBloco(blocoEl.dataset.apbBlock) : null;
            if (b && b.imgLadoSrc) abrirLightbox(b.imgLadoSrc, b.imgLadoAlt);
            return;
        }
        const menuLink = t.closest ? t.closest('[data-apb-menu-pagina]') : null;
        if (menuLink) {
            e.preventDefault();
            e.stopPropagation();
            acaoIrParaPagina(menuLink.dataset.apbMenuPagina);
            return;
        }
        const secMenuLink = t.closest ? t.closest('[data-apb-ms-link]') : null;
        if (secMenuLink) {
            e.preventDefault();
            e.stopPropagation();
            selecionar('secao', secMenuLink.dataset.apbMsLink);
            rolarParaSelecao();
            return;
        }
        const secWrap = t.closest ? t.closest('[data-apb-sec]') : null;
        const blkWrap = t.closest ? t.closest('[data-apb-block]') : null;

        const secBtn = t.closest ? t.closest('[data-apb-sec-action]') : null;
        if (secBtn && secWrap) {
            e.preventDefault();
            e.stopPropagation();
            aplicarAcaoSecao(secBtn.dataset.apbSecAction, secWrap.dataset.apbSec);
            return;
        }
        const blkBtn = t.closest ? t.closest('[data-apb-block-action]') : null;
        if (blkBtn && blkWrap) {
            e.preventDefault();
            e.stopPropagation();
            aplicarAcaoBloco(blkBtn.dataset.apbBlockAction, blkWrap.dataset.apbBlock);
            return;
        }
        const addBloco = t.closest ? t.closest('[data-apb-add-block]') : null;
        if (addBloco && secWrap) {
            e.preventDefault();
            e.stopPropagation();
            acaoAdicionarBloco(addBloco.dataset.apbAddBlock, secWrap.dataset.apbSec);
            return;
        }
        const addSecao = t.closest ? t.closest('[data-apb-add-secao]') : null;
        if (addSecao) {
            e.preventDefault();
            e.stopPropagation();
            acaoNovaSecao(addSecao.dataset.apbAddSecao);
            return;
        }
        const addBlocoBarra = t.closest ? t.closest('[data-apb-add]') : null;
        if (addBlocoBarra) {
            e.preventDefault();
            e.stopPropagation();
            acaoAdicionarBloco(addBlocoBarra.dataset.apbAdd, secWrap ? secWrap.dataset.apbSec : null);
            return;
        }
        const imgBtn = t.closest ? t.closest('[data-apb-img-escolher]') : null;
        if (imgBtn && blkWrap) {
            e.preventDefault();
            e.stopPropagation();
            escolherImagem(blkWrap.dataset.apbBlock);
            return;
        }
        const imgLadoBtn = t.closest ? t.closest('[data-apb-img-lado-escolher]') : null;
        if (imgLadoBtn && blkWrap) {
            e.preventDefault();
            e.stopPropagation();
            escolherImagem(blkWrap.dataset.apbBlock, true);
            return;
        }
        const linkRico = t.closest ? t.closest('a[href]') : null;
        if (linkRico && refs.canvasWrap.contains(linkRico) && !previa) {
            const campo = linkRico.closest('[contenteditable="true"]');
            if (campo) {
                // O clique só posiciona o cursor e seleciona o bloco. A edição do
                // link/botão fica nos botões do inspetor e na barra de formatação.
                e.preventDefault();
                e.stopPropagation();
                if (campoAtivo !== campo) {
                    flushEdicao();
                    campoAtivo = campo;
                    antesEdicao = snapshot();
                }
                const blocoWrap = linkRico.closest('[data-apb-block]');
                if (blocoWrap && (selecao.tipo !== 'bloco' || selecao.id !== blocoWrap.dataset.apbBlock)) {
                    selecionar('bloco', blocoWrap.dataset.apbBlock);
                }
                if (!campo.dataset.singleLine) mostrarFmtbar(campo);
                return;
            }
        }
        const link = t.closest ? t.closest('a') : null;
        if (link && refs.canvasWrap.contains(link)) {
            if (!previa) {
                e.preventDefault();
                const bl = link.closest('[data-apb-block]');
                if (bl) selecionar('bloco', bl.dataset.apbBlock);
            }
            return;
        }
        if (blkWrap) {
            if (selecao.tipo !== 'bloco' || selecao.id !== blkWrap.dataset.apbBlock) {
                selecionar('bloco', blkWrap.dataset.apbBlock);
            }
        } else if (secWrap) {
            if (selecao.tipo !== 'secao' || selecao.id !== secWrap.dataset.apbSec) {
                selecionar('secao', secWrap.dataset.apbSec);
            }
        } else if (t.closest && t.closest('.apb-page')) {
            selecionar('pagina', null);
        }
    }

    function aoFocarCampo(e) {
        const el = e.target.closest ? e.target.closest('[contenteditable="true"]') : null;
        if (!el) return;
        if (campoAtivo !== el) {
            flushEdicao();
            campoAtivo = el;
            antesEdicao = snapshot();
        }
        const blkWrap = el.closest('[data-apb-block]');
        const secWrap = el.closest('[data-apb-sec]');
        if (blkWrap) {
            if (selecao.tipo !== 'bloco' || selecao.id !== blkWrap.dataset.apbBlock) selecionar('bloco', blkWrap.dataset.apbBlock);
        } else if (secWrap) {
            if (selecao.tipo !== 'secao' || selecao.id !== secWrap.dataset.apbSec) selecionar('secao', secWrap.dataset.apbSec);
        }
        if (!el.dataset.singleLine) mostrarFmtbar(el);
        else esconderFmtbar();
    }

    function aoClicarListaPaginas(e) {
        const li = e.target.closest('[data-apb-pagina]');
        if (!li) return;
        const acao = e.target.closest('[data-apb-pagina-acao]');
        if (acao) {
            e.preventDefault();
            e.stopPropagation();
            if (acao.dataset.apbPaginaAcao === 'dup') {
                acaoIrParaPagina(li.dataset.apbPagina);
                acaoDuplicarPagina();
            } else {
                acaoIrParaPagina(li.dataset.apbPagina);
                acaoExcluirPagina();
            }
            return;
        }
        acaoIrParaPagina(li.dataset.apbPagina);
    }

    function aoClicarListaSecoes(e) {
        const li = e.target.closest('[data-apb-secao-item]');
        if (!li) return;
        const acao = e.target.closest('[data-apb-secao-acao]');
        if (acao) {
            e.preventDefault();
            e.stopPropagation();
            aplicarAcaoSecao(acao.dataset.apbSecaoAcao, li.dataset.apbSecaoItem);
            return;
        }
        selecionar('secao', li.dataset.apbSecaoItem);
        rolarParaSelecao();
    }

    function pedirNovaPagina() {
        prompt('Nova página', 'Dê um nome para a nova página. O nome também define o arquivo exportado.', 'Nova página', 'Criar').then(function (nome) {
            if (nome === null || nome === '') return;
            acaoNovaPagina(nome);
        });
    }

    function aoTeclarGlobal(e) {
        if (!aberto) return;
        const modalAberto = refs.modal && refs.modal.classList.contains('apb-aberto');
        const aparenciaAberta = refs.btnModal && refs.btnModal.classList.contains('apb-aberto');
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (modalAberto) { fecharModal(null); return; }
            if (aparenciaAberta) { fecharAparenciaBotao(); return; }
            if (refs.lightbox && refs.lightbox.classList.contains('apb-aberto')) { fecharLightbox(); return; }
            if (refs.exportMenu.classList.contains('apb-aberto')) { esconderMenuExport(); return; }
            if (previa) { sairDaPrevia(); return; }
            esconderFmtbar();
            return;
        }
        if (modalAberto || aparenciaAberta) return;
        const ctrl = e.ctrlKey || e.metaKey;
        const tecla = String(e.key || '').toLowerCase();
        if (ctrl && tecla === 's') {
            e.preventDefault();
            e.stopPropagation();
            flushEdicao();
            flushInsp();
            salvarLocal(false);
            return;
        }
        if (ctrl && tecla === 'z' && !e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            flushEdicao();
            flushInsp();
            desfazer();
            return;
        }
        if (ctrl && (tecla === 'y' || (tecla === 'z' && e.shiftKey))) {
            e.preventDefault();
            e.stopPropagation();
            flushEdicao();
            flushInsp();
            refazer();
        }
    }


    function blocoExportHTML(b) {
        const alinhamento = ['left', 'center', 'right'].indexOf(b.alinhamento) >= 0 ? b.alinhamento : 'left';
        if (b.tipo === 'texto') {
            return '<div class="blk blk--texto" style="text-align:' + alinhamento + '">' + sanitizarHTML(b.html) + '</div>';
        }
        if (b.tipo === 'lista') {
            const html = sanitizarHTML(b.html);
            return html ? '<div class="blk blk--lista" style="text-align:' + alinhamento + '">' + html + '</div>' : '';
        }
        if (b.tipo === 'titulo') {
            const nivel = ['h2', 'h3', 'h4'].indexOf(b.nivel) >= 0 ? b.nivel : 'h3';
            return '<' + nivel + ' class="blk blk--titulo" style="text-align:' + alinhamento + '">' + esc(b.texto) + '</' + nivel + '>';
        }
        if (b.tipo === 'imagem') {
            const src = urlImagemSegura(b.src);
            if (!src) return '';
            const pequena = b.pequena === true;
            const alvo = 'ampliar-' + String(b.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
            const linkAmpliar = pequena ? '<a class="img-ampliar" href="#' + alvo + '">Clique para ampliar a imagem</a>' : '';
            const legenda = b.legenda ? '<figcaption>' + esc(b.legenda) + '</figcaption>' : '';
            const lightbox = pequena
                ? '<div class="img-lightbox" id="' + alvo + '" role="dialog" aria-label="Imagem ampliada">' +
                    '<a class="img-lightbox-fechar" href="#" aria-label="Fechar imagem ampliada">×</a>' +
                    '<img src="' + esc(src) + '" alt="' + esc(b.alt) + '"></div>'
                : '';
            const textoLado = b.textoLadoAtivo === true ? sanitizarHTML(b.textoLado) : '';
            const temTexto = textoLado.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0;
            const srcLado = b.imgLadoAtivo === true ? urlImagemSegura(b.imgLadoSrc) : '';
            if (temTexto || srcLado) {
                let colunaLado = '<div class="blk-img-texto-conteudo">' + textoLado + '</div>';
                let lightboxLado = '';
                if (srcLado) {
                    const alvoLado = 'ampliar-lado-' + String(b.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
                    const pequenaLado = b.imgLadoPequena === true;
                    const ampliavel = pequenaLado || b.imgLadoAmpliavel === true;
                    const linkLado = ampliavel ? '<a class="img-ampliar" href="#' + alvoLado + '">Clique para ampliar a imagem</a>' : '';
                    const estreita = b.imgLadoLargura < 100;
                    colunaLado = '<div class="blk-img-lado' + (estreita ? ' blk-img-lado-pequena' : '') + '">' +
                        '<figure style="width:' + b.imgLadoLargura + '%"><img src="' + esc(srcLado) + '" alt="' + esc(b.imgLadoAlt) + '" loading="lazy" style="width:100%">' +
                        (b.imgLadoLegenda ? '<figcaption>' + esc(b.imgLadoLegenda) + '</figcaption>' : '') + linkLado + '</figure></div>';
                    if (ampliavel) {
                        lightboxLado = '<div class="img-lightbox" id="' + alvoLado + '" role="dialog" aria-label="Imagem ampliada">' +
                            '<a class="img-lightbox-fechar" href="#" aria-label="Fechar imagem ampliada">×</a>' +
                            '<img src="' + esc(srcLado) + '" alt="' + esc(b.imgLadoAlt) + '"></div>';
                    }
                }
                return '<div class="blk blk--imagem blk--imagem-texto" style="text-align:' + alinhamento + '">' +
                    '<div class="blk-img-texto">' +
                    '<figure style="width:' + b.largura + '%"><img src="' + esc(src) + '" alt="' + esc(b.alt) + '" loading="lazy" style="width:100%">' +
                    legenda + linkAmpliar + '</figure>' +
                    colunaLado + '</div>' + lightbox + lightboxLado + '</div>';
            }
            // Mesmo modelo no normal e no pequeno: a largura fica na figura e a imagem preenche.
            const cls = pequena ? ' blk blk--imagem blk--imagem-pequena' : ' blk blk--imagem';
            return '<div class="' + cls.trim() + '" style="text-align:' + alinhamento + '">' +
                '<figure style="width:' + b.largura + '%"><img src="' + esc(src) + '" alt="' + esc(b.alt) + '" loading="lazy" style="width:100%">' +
                legenda + linkAmpliar + '</figure></div>' + lightbox;
        }
        if (b.tipo === 'video') {
            const info = videoEmbed(b.url);
            if (!info) return '';
            const largura = Math.min(100, Math.max(25, parseInt(b.largura, 10) || 100));
            return '<div class="blk blk--video" style="text-align:' + alinhamento + '">' +
                '<div class="blk-video" style="width:' + largura + '%"><div class="blk-video-frame">' +
                '<iframe src="' + esc(info.src) + '" title="Vídeo do ' + esc(info.servico) + '" loading="lazy" ' +
                'referrerpolicy="strict-origin-when-cross-origin" ' +
                'allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>' +
                '</div></div></div>';
        }
        if (b.tipo === 'atores') {
            const itens = Array.isArray(b.itens) ? b.itens : [];
            if (!itens.length) return '';
            return '<div class="blk blk--atores">' + itens.map(function (item, indice) {
                const estilo = estilosAtor(item);
                return '<details class="blk-ator"' + (estilo ? ' style="' + esc(estilo) + '"' : '') + '>' +
                    atorSumarioHTML(item.titulo || 'Ator ' + (indice + 1), false, item, b.id) +
                    '<div class="blk-ator-corpo">' +
                    (item.descricao ? '<p class="blk-ator-desc">' + esc(item.descricao) + '</p>' : '') +
                    atorJornadaHTML(item, false, b.id) + linkAtorHTML(item, false) +
                    '</div></details>';
            }).join('') + itens.map(function (item) { return atorLightboxHTML(item, b.id); }).join('') + '</div>';
        }
        if (b.tipo === 'etapas') {
            const itens = Array.isArray(b.itens) ? b.itens : [];
            if (!itens.length) return '';
            const estilos = estilosEtapas(b);
            return '<div class="blk blk--etapas"' + (estilos.bloco ? ' style="' + esc(estilos.bloco) + '"' : '') + '>' +
                '<ol class="blk-etapas' + (estilos.compacta ? ' blk-etapas--compactas' : '') + '"' +
                (estilos.lista ? ' style="' + esc(estilos.lista) + '"' : '') + '>' + itens.map(function (item, indice) {
                const titulo = '<strong class="blk-etapa-titulo">' + esc(item.titulo || 'Etapa ' + (indice + 1)) + '</strong>';
                const descricao = item.descricao ? '<span class="blk-etapa-desc">' + esc(item.descricao) + '</span>' : '';
                if (estilos.compacta) {
                    return '<li class="blk-etapa">' +
                        '<span class="blk-etapa-corpo">' + titulo + '</span>' +
                        descricao + linkEtapaHTML(item, false) +
                        '</li>';
                }
                return '<li class="blk-etapa">' +
                    '<span class="blk-etapa-num" aria-hidden="true">' + (indice + 1) + '</span>' +
                    titulo + descricao + linkEtapaHTML(item, false) +
                    '</li>';
            }).join('') + '</ol></div>';
        }
        if (b.tipo === 'link') {
            const href = urlSegura(b.href) || '#';
            const alvo = b.novaAba ? ' target="_blank" rel="noopener noreferrer"' : '';
            const botao = b.estilo !== 'link';
            const classe = botao ? 'btn btn--' + tamanhoBotaoLink(b.btnTamanho) : 'btn btn--link';
            const estilo = botao ? estiloBotaoLink(b) : '';
            const linkHTML = '<a class="' + classe + '"' + (estilo ? ' style="' + estilo + '"' : '') +
                ' href="' + esc(href) + '"' + alvo + '>' + esc(b.texto) + '</a>';
            const textoLado = b.textoLadoAtivo === true ? sanitizarHTML(b.textoLado) : '';
            const temTexto = textoLado.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0;
            return '<div class="blk blk--link" style="text-align:' + alinhamento + '">' +
                (temTexto
                    ? '<div class="blk-link-lado">' + linkHTML + '<div class="blk-link-lado-texto">' + textoLado + '</div></div>'
                    : linkHTML) + '</div>';
        }
        if (b.tipo === 'citacao') {
            const html = sanitizarHTML(b.html);
            if (!html) return '';
            let estilo = 'text-align:' + alinhamento;
            if (b.fundoAtivo === true && b.fundo) {
                estilo += ';background:' + b.fundo + ';color:' + (fundoEscuro(b.fundo) ? '#f8fafc' : '#1e293b');
            }
            return '<blockquote class="blk blk--citacao" style="' + estilo + '">' + html +
                (b.autor ? '<footer>— ' + esc(b.autor) + '</footer>' : '') + '</blockquote>';
        }
        if (b.tipo === 'divisor') return '<hr class="blk-divisor">';
        if (b.tipo === 'espacador') return '<div class="blk blk--espaco" style="height:' + b.altura + 'px" aria-hidden="true"></div>';
        return '';
    }

    function secaoExportHTML(sec, expandida) {
        const ancora = sec.ancora || sec.id;
        let classes = 'sec sec--' + esc(sec.preset);
        if (secaoAceitaFundoAvancado(sec)) {
            classes += ' sec--titulo-' + classeAlinhamentoSecao(sec);
        }
        const estiloFundo = estiloFundoSecao(sec);
        if (estiloFundo) {
            classes += fundoEscuroSecao(sec) ? ' sec--fundo-escuro' : ' sec--fundo-claro';
        }
        const estilo = estiloFundo ? ' style="' + estiloFundoInline(estiloFundo) + '"' : '';
        let html = '<section class="' + classes + '" id="' + esc(ancora) + '"' + estilo + '>';
        if (sec.titulo || sec.subtitulo) {
            html += '<header class="sec-head">';
            if (sec.titulo) html += '<h2 class="sec-title">' + esc(sec.titulo) + '</h2>';
            if (sec.subtitulo) html += '<p class="sec-sub">' + esc(sec.subtitulo) + '</p>';
            html += '</header>';
        }
        const blocos = sec.blocos.map(blocoExportHTML).filter(Boolean).join('');
        const conteudo = blocos || '<p class="blk blk--texto">Esta seção ainda não tem conteúdo.</p>';
        html += '<details class="sec-dobra"' + (expandida ? ' open' : '') + '>' +
            '<summary class="sec-dobra-btn" title="Ocultar ou expandir o conteúdo desta seção" aria-label="Ocultar ou expandir o conteúdo desta seção">' +
            '<span class="sec-dobra-rotulo sec-dobra-rotulo--ocultar">Ocultar</span>' +
            '<span class="sec-dobra-rotulo sec-dobra-rotulo--expandir">Expandir</span>' +
            '<span class="sec-dobra-seta" aria-hidden="true"></span>' +
            '</summary>' +
            '<div class="sec-dobra-conteudo">' + conteudo + '</div>' +
            '</details>';
        html += '</section>';
        return html;
    }

    function cssExportacao(pg) {
        const fonte = FONTES[fonteValida(pg.tema.fonte)].stack;
        // Na exportação a página ocupa toda a largura da janela; a prévia do editor mantém a largura configurada.
        return ':root{--primary:' + pg.tema.primaria + ';--bg:' + pg.tema.fundo + ';--fg:' + pg.tema.texto + ';--soft:' + corRgba(pg.tema.primaria, 0.09) + ';--etapas-fg:' + (fundoEscuro(pg.tema.primaria) ? '#ffffff' : '#0f172a') + ';--etapas-badge:' + (fundoEscuro(pg.tema.primaria) ? 'rgba(255,255,255,.22)' : 'rgba(15,23,42,.14)') + ';--max:100%}' +
            '*{box-sizing:border-box}' +
            'html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}' +
            'body{margin:0;background:var(--bg);color:var(--fg);font-family:' + fonte + ';line-height:1.65;-webkit-font-smoothing:antialiased}' +
            'img{max-width:100%;height:auto;display:block}' +
            'a{color:var(--primary);text-decoration:none}' +
            '.page{max-width:var(--max);margin:0 auto;padding:0 24px}' +
            '.sec{position:relative;padding:64px 0;border-top:1px solid rgba(15,23,42,.08);scroll-margin-top:64px}' +
            '.sec:first-child{border-top:0}' +
            '.sec-head{margin:0 0 28px;padding-right:130px}' +
            '.sec-dobra-btn{position:absolute;top:58px;right:24px;z-index:5;display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border:1px solid rgba(15,23,42,.16);border-radius:8px;background:rgba(255,255,255,.9);color:inherit;font:inherit;font-size:.85rem;font-weight:600;line-height:1;cursor:pointer;list-style:none;user-select:none;box-shadow:0 2px 8px rgba(15,23,42,.06)}' +
            '.sec-dobra-btn::-webkit-details-marker{display:none}' +
            '.sec-dobra-btn::marker{content:""}' +
            '.sec-dobra-btn:hover{border-color:var(--primary);color:var(--primary)}' +
            '.sec-dobra-btn:focus-visible{outline:2px solid var(--primary);outline-offset:2px}' +
            '.sec-dobra-seta{display:inline-block;width:8px;height:8px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg) translateY(-2px);transition:transform .15s}' +
            '.sec-dobra:not([open]) .sec-dobra-seta{transform:rotate(-45deg) translateY(-2px)}' +
            '.sec-dobra-rotulo--expandir{display:none}' +
            '.sec-dobra:not([open]) .sec-dobra-rotulo--ocultar{display:none}' +
            '.sec-dobra:not([open]) .sec-dobra-rotulo--expandir{display:inline}' +
            '.sec--fundo-escuro .sec-dobra-btn{background:rgba(30,41,59,.9);border-color:rgba(255,255,255,.28)}' +
            '.sec--hero .sec-dobra-btn{top:90px;background:rgba(255,255,255,.14);border-color:rgba(255,255,255,.45);color:#fff;box-shadow:none}' +
            '.sec--hero .sec-dobra-btn:hover{border-color:#fff}' +
            '.sec-title{font-size:clamp(1.6rem,3vw,2.1rem);line-height:1.2;margin:0 0 8px;letter-spacing:-.01em}' +
            '.sec-sub{margin:0;font-size:1.05rem;opacity:.75}' +
            '.sec--destaque{background:var(--soft)}' +
            '.sec--destaque .sec-title{color:var(--primary)}' +
            '.sec--hero{background:linear-gradient(135deg,var(--primary) 0%,#0f172a 120%);padding:96px 0;text-align:center;color:#fff}' +
            '.sec--hero .sec-title{color:#fff;font-size:clamp(2rem,5vw,3.2rem)}' +
            '.sec--hero .sec-sub{color:rgba(255,255,255,.86);font-size:1.15rem;max-width:46em;margin:0 auto}' +
            '.sec--hero .blk--texto,.sec--hero .blk--lista,.sec--hero .blk--titulo,.sec--hero .blk--citacao{color:#fff}' +
            '.sec--hero .blk--citacao{background:rgba(255,255,255,.1);border-left-color:#fff}' +
            '.sec--hero .blk--link .btn{background:#fff;color:#0f172a}' +
            '.sec--hero .blk--link .btn--link{background:none;color:#fff}' +
            '.sec--hero .blk--imagem figcaption{color:rgba(255,255,255,.8)}' +
            '.sec--titulo-esquerda .sec-head{text-align:left}' +
            '.sec--titulo-centro .sec-head{text-align:center}' +
            '.sec--titulo-direita .sec-head{text-align:right}' +
            '.sec--hero.sec--titulo-esquerda .sec-sub{margin-left:0;margin-right:0}' +
            '.sec--hero.sec--titulo-direita .sec-sub{margin-left:auto;margin-right:0}' +
            '.blk{margin:0 0 18px}' +
            '.blk:last-child{margin-bottom:0}' +
            '.blk--texto,.blk--lista{font-size:1.03rem}' +
            '.blk--texto p,.blk--lista p{margin:0 0 14px}' +
            '.blk--texto p:last-child{margin-bottom:0}' +
            '.blk h2,.blk h3,.blk h4{line-height:1.25;margin:22px 0 10px}' +
            '.blk ul,.blk ol{padding-left:1.35em;margin:0 0 14px}' +
            '.blk li{margin:6px 0}' +
            '.blk--citacao{margin:0;padding:16px 22px;border-left:4px solid var(--primary);background:var(--soft);border-radius:0 10px 10px 0;font-size:1.08rem}' +
            '.blk--citacao p{margin:0}' +
            '.blk--citacao footer{margin-top:8px;font-size:.92rem;opacity:.72}' +
            '.blk--imagem figure{margin:0 auto;display:inline-block;max-width:100%}' +
            '.blk--imagem img{border-radius:10px;margin:0 auto}' +
            '.blk--imagem figcaption{margin-top:8px;font-size:.9rem;opacity:.7}' +
            '.blk--imagem .img-ampliar{display:inline-block;margin-top:6px;font-size:.9rem;font-weight:600;text-decoration:underline}' +
            '.sec--hero .blk--imagem .img-ampliar{color:#fff}' +
            '.blk-img-texto{display:flex;flex-wrap:wrap;align-items:flex-start;gap:22px}' +
            '.blk-img-texto>figure{display:block;flex:0 0 auto;margin:0;max-width:100%}' +
            '.blk-img-texto-conteudo{flex:1 1 260px;min-width:0;text-align:left}' +
            '.blk-img-lado{flex:1 1 260px;min-width:0}' +
            '.blk-img-lado figure{display:block;margin:0;max-width:100%}' +
            '.blk-img-lado img{display:block;max-width:100%;border-radius:10px}' +
            '.blk-img-lado figcaption{margin-top:8px;font-size:.9rem;opacity:.7}' +
            '.blk-img-lado-pequena figure{margin:0 auto}' +
            '.img-lightbox{display:none;position:fixed;inset:0;z-index:9999;padding:28px;background:rgba(15,23,42,.9);align-items:center;justify-content:center}' +
            '.img-lightbox:target{display:flex}' +
            '.img-lightbox img{width:auto;max-width:94vw;max-height:86vh;border-radius:10px;box-shadow:0 24px 60px rgba(0,0,0,.5)}' +
            '.img-lightbox-fechar{position:fixed;top:14px;right:22px;color:#fff;font-size:2rem;line-height:1;text-decoration:none;font-weight:400}' +
            /* Atores e jornada: cartão [+]/[-] com conteúdo lateral + lightbox :target, sem JavaScript. */
            '.blk--atores{display:flex;flex-direction:column;gap:12px}' +
            '.blk-ator{display:grid;grid-template-columns:minmax(140px,220px) 36px minmax(0,1fr);gap:8px;align-items:stretch;margin:0;padding:10px;border:1px solid rgba(15,23,42,.12);border-radius:10px;background:#fff;box-shadow:0 2px 10px rgba(15,23,42,.05)}' +
            '.blk-ator-sum{display:contents;list-style:none}' +
            '.blk-ator-sum::-webkit-details-marker{display:none}' +
            '.blk-ator-sum::marker{content:""}' +
            '.blk-ator-card{grid-column:1;grid-row:1;display:flex;align-items:center;justify-content:center;padding:12px;background:#fff;border:3px solid var(--ator-cor,var(--primary));border-radius:3px;color:var(--ator-cor,var(--primary));font-size:1rem;font-weight:700;line-height:1.2;text-align:center}' +
            '.blk-ator-toggle{grid-column:2;grid-row:1;display:flex;align-items:center;justify-content:center;min-height:48px;border:1px solid rgba(15,23,42,.16);border-radius:4px;background:rgba(15,23,42,.04);color:#0f172a;font-size:.9rem;font-weight:800;cursor:pointer;user-select:none}' +
            '.blk-ator-sinal--menos{display:none}' +
            '.blk-ator[open] .blk-ator-sinal--mais{display:none}' +
            '.blk-ator[open] .blk-ator-sinal--menos{display:inline}' +
            '.blk-ator-previews{grid-column:3;grid-row:1;display:none;align-items:flex-start;gap:10px;flex-wrap:wrap}' +
            '.blk-ator:not([open]) .blk-ator-previews{display:flex}' +
            '.blk-ator-preview{display:flex;flex-direction:column;align-items:flex-start;gap:5px;padding:6px;border:1px dashed rgba(15,23,42,.18);border-radius:6px;background:rgba(15,23,42,.02);color:inherit;text-decoration:none;cursor:zoom-in;width:96px;max-width:100%}' +
            '.blk-ator-preview:hover{background:rgba(15,23,42,.06)}' +
            '.blk-ator-preview img{width:82px;height:60px;object-fit:cover;object-position:top left;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.18)}' +
            '.blk-ator-preview span{font-size:.72rem;font-weight:600;opacity:.75;line-height:1.3}' +
            '.blk-ator-mini-legenda{max-width:82px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.blk-ator-mini-ampliar{color:var(--primary);text-decoration:underline}' +
            '.blk-ator-mini-legenda{max-width:82px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            '.blk-ator-mini-ampliar{color:var(--primary);text-decoration:underline;text-underline-offset:3px}' +
            '.blk-ator::details-content{content-visibility:visible!important;display:contents}' +
            '.blk-ator-corpo{grid-column:3;grid-row:1;display:none;flex-wrap:wrap;gap:10px 16px;align-items:flex-start;padding:12px 16px;border-radius:4px;background:var(--ator-soft,rgba(15,23,42,.05))}' +
            '.blk-ator[open] .blk-ator-corpo{display:flex}' +
            '.blk-ator-desc{flex:1 1 240px;margin:0;font-size:.95rem;line-height:1.6;text-align:left}' +
            '.blk-ator-jornadas{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;flex:0 0 auto;max-width:100%}' +
            '.blk-ator-jornada{flex:0 0 auto;margin:0;max-width:100%;width:96px}' +
            '.blk-ator-jornada img{display:block;width:84px;height:84px;object-fit:cover;object-position:top left;border-radius:4px;box-shadow:0 2px 6px rgba(0,0,0,.18)}' +
            '.blk-ator-ampliar{display:block;margin-top:6px;color:var(--primary);font-size:.72rem;font-weight:700;text-decoration:underline;text-underline-offset:3px}' +
            '.blk-ator-jornada figcaption{margin-top:6px;font-size:.78rem;opacity:.75;line-height:1.3}' +
            '.blk-ator-link{flex:0 0 auto;color:var(--primary);font-size:.9rem;font-weight:700;text-decoration:underline;text-underline-offset:3px}' +
            '@media(max-width:640px){.blk-ator{grid-template-columns:1fr}' +
            '.blk-ator-card,.blk-ator-toggle,.blk-ator-previews,.blk-ator-corpo{grid-column:1;grid-row:auto}' +
            '.blk-ator-toggle{min-height:30px}}' +
            '.img-lightbox-legenda{margin:14px 0 0;color:#fff;font-size:.9rem;text-align:center}' +
            '.blk--link .btn{display:inline-block;padding:12px 22px;border-radius:8px;background:var(--primary);color:#fff;font-weight:600}' +
            '.richtext-btn{display:inline-block;padding:10px 20px;border-radius:8px;background:var(--primary);color:#fff;font-weight:600;text-decoration:none}' +
            '.sec--hero .richtext-btn{background:#fff;color:#0f172a}' +
            '.blk-link-lado{display:inline-flex;align-items:center;gap:18px;max-width:100%;flex-wrap:nowrap;text-align:left;vertical-align:middle}' +
            '.blk-link-lado-texto{flex:1 1 240px;min-width:0;max-width:40em;color:var(--fg);font-size:1rem;line-height:1.65}' +
            '.blk-link-lado>.btn{flex:0 0 auto;white-space:nowrap}' +
            '.blk-link-lado-texto p{margin:0 0 10px}' +
            '.blk-link-lado-texto p:last-child{margin-bottom:0}' +
            '.blk--link .btn--pequeno{padding:8px 14px;font-size:.9rem}' +
            '.blk--link .btn--medio{padding:12px 22px;font-size:1rem}' +
            '.blk--link .btn--grande{padding:16px 30px;font-size:1.15rem}' +
            '.blk--video{width:100%}' +
            '.blk-video{display:inline-block;max-width:100%}' +
            '.blk-video-frame{position:relative;width:100%;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#0f172a}' +
            '.blk-video-frame iframe{position:absolute;inset:0;width:100%;height:100%;border:0}' +
            /* Etapas em chevrons: seqüência horizontal com rolagem quando não couber. */
            '.blk--etapas{width:100%;max-width:100%}' +
            '.blk-etapas{list-style:none;display:flex;align-items:stretch;gap:0;margin:0;padding:0 0 4px;overflow-x:auto;scrollbar-width:thin}' +
            '.blk-etapa{flex:0 0 var(--etapa-larg,175px);position:relative;display:flex;flex-direction:column;justify-content:center;min-height:var(--etapa-alt,132px);margin-left:-14px;padding:18px 26px 18px 34px;background:var(--etapa-cor,var(--primary));color:var(--etapa-fg,var(--etapas-fg));clip-path:polygon(0 0,calc(100% - 16px) 0,100% 50%,calc(100% - 16px) 100%,0 100%,16px 50%)}' +
            '.blk-etapa:first-child{margin-left:0;padding-left:20px;clip-path:polygon(0 0,calc(100% - 16px) 0,100% 50%,calc(100% - 16px) 100%,0 100%)}' +
            '.blk-etapa:last-child{clip-path:polygon(0 0,100% 0,100% 100%,0 100%,16px 50%)}' +
            '.blk-etapa:only-child{clip-path:polygon(0 0,100% 0,100% 100%,0 100%)}' +
            '.blk-etapa-num{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin-bottom:8px;border-radius:50%;background:var(--etapa-badge,var(--etapas-badge));font-size:.8rem;font-weight:800;line-height:1}' +
            '.blk-etapa-titulo{display:block;font-size:1rem;line-height:1.25;margin-bottom:6px}' +
            '.blk-etapa-desc{display:block;font-size:.86rem;line-height:1.45;opacity:.92}' +
            '.blk-etapa-link{display:inline-block;margin-top:10px;color:var(--etapa-fg,var(--etapas-fg));font-size:.86rem;font-weight:700;text-decoration:underline;text-underline-offset:3px}' +
            '@media(max-width:640px){.blk-etapa{padding:14px 22px 14px 30px}.blk-etapa:first-child{padding-left:16px}}' +
            '.blk-etapas--compactas .blk-etapa{display:block;min-height:0;padding:0;background:none;color:var(--fg);clip-path:none}' +
            '.blk-etapas--compactas .blk-etapa:first-child,.blk-etapas--compactas .blk-etapa:last-child,.blk-etapas--compactas .blk-etapa:only-child{padding-left:0;clip-path:none}' +
            '.blk-etapas--compactas .blk-etapa-corpo{display:flex;align-items:center;height:var(--etapa-alt,132px);padding:2px 16px 2px 24px;background:var(--etapa-cor,var(--primary));color:var(--etapa-fg,var(--etapas-fg));clip-path:polygon(0 0,calc(100% - 16px) 0,100% 50%,calc(100% - 16px) 100%,0 100%,16px 50%)}' +
            '.blk-etapas--compactas .blk-etapa:first-child .blk-etapa-corpo{padding-left:12px;clip-path:polygon(0 0,calc(100% - 16px) 0,100% 50%,calc(100% - 16px) 100%,0 100%)}' +
            '.blk-etapas--compactas .blk-etapa:last-child .blk-etapa-corpo{clip-path:polygon(0 0,100% 0,100% 100%,0 100%,16px 50%)}' +
            '.blk-etapas--compactas .blk-etapa:only-child .blk-etapa-corpo{clip-path:polygon(0 0,100% 0,100% 100%,0 100%)}' +
            '.blk-etapas--compactas .blk-etapa-titulo{margin:0;font-size:.69rem;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
            '.blk-etapas--compactas .blk-etapa-desc{display:block;padding:6px 16px 0 24px;font-size:.72rem;line-height:1.35;opacity:.82}' +
            '.blk-etapas--compactas .blk-etapa:first-child .blk-etapa-desc{padding-left:12px}' +
            '.blk-etapas--compactas .blk-etapa-link{display:inline-block;margin:4px 16px 0 24px;color:var(--primary);font-size:.68rem;font-weight:700;text-decoration:underline;text-underline-offset:2px}' +
            '.blk-etapas--compactas .blk-etapa:first-child .blk-etapa-link{margin-left:12px}' +
            '.blk--link .btn--link{background:none;color:var(--primary);padding:0;text-decoration:underline}' +
            '.blk-divisor{border:0;border-top:1px solid rgba(15,23,42,.14);margin:28px 0}' +
            '.site-menu{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;max-width:var(--max);margin:0 auto;padding:18px 24px;border-bottom:1px solid rgba(15,23,42,.1)}' +
            '.site-brand{font-weight:800;font-size:1.05rem;color:var(--fg);letter-spacing:-.01em}' +
            '.site-nav{min-width:0}' +
            '.site-nav-list{display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;list-style:none;margin:0;padding:0}' +
            '.site-nav-list a{display:inline-block;padding:6px 2px;font-size:.95rem;font-weight:600;color:var(--fg);border-bottom:2px solid transparent}' +
            '.site-nav-list a:hover{color:var(--primary)}' +
            '.site-nav-list a[aria-current="page"]{color:var(--primary);border-bottom-color:var(--primary)}' +
            '.section-menu{position:sticky;top:0;z-index:20;background:var(--bg);border-bottom:1px solid rgba(15,23,42,.1)}' +
            '.section-menu-list{display:flex;align-items:center;gap:var(--menu-gap,16px);max-width:var(--max);margin:0 auto;padding:10px 24px;list-style:none;overflow-x:auto;white-space:nowrap;scrollbar-width:thin}' +
            '.menu-alinhar-center .section-menu-list{justify-content:center}' +
            '.menu-alinhar-right .section-menu-list{justify-content:flex-end}' +
            '.section-menu-list a{display:inline-block;padding:6px 2px;font-size:.9rem;font-weight:600;color:var(--menu-texto,var(--fg));background:var(--menu-fundo,transparent);border:0;border-bottom:var(--menu-borda-largura,2px) solid var(--menu-borda,transparent);border-radius:0;text-decoration:none;transition:background .16s ease,color .16s ease,border-color .16s ease,transform .16s ease,box-shadow .16s ease}' +
            '.section-menu-list a:hover{color:var(--menu-hover-texto,var(--primary));background:var(--menu-hover-fundo,transparent);border-bottom-color:var(--menu-hover-borda,var(--primary))}' +
            '.section-menu-list a[aria-current="page"]{color:var(--menu-hover-texto,var(--primary));border-bottom-color:var(--menu-hover-borda,var(--primary))}' +
            '.menu-estilo-pilula .section-menu-list a,.menu-estilo-botao .section-menu-list a{padding:8px 16px;color:var(--menu-texto,#fff);background:var(--menu-fundo,var(--primary));border:var(--menu-borda-largura,2px) solid var(--menu-borda,transparent);border-radius:var(--menu-raio,8px)}' +
            '.menu-estilo-pilula .section-menu-list a{border-radius:999px}' +
            '.menu-estilo-pilula .section-menu-list a:hover,.menu-estilo-botao .section-menu-list a:hover{color:var(--menu-hover-texto,var(--menu-texto,#fff));background:var(--menu-hover-fundo,var(--menu-fundo,var(--primary)));border-color:var(--menu-hover-borda,var(--menu-borda,transparent))}' +
            '.menu-estilo-pilula .section-menu-list a[aria-current="page"],.menu-estilo-botao .section-menu-list a[aria-current="page"]{color:var(--menu-hover-texto,var(--menu-texto,#fff));background:var(--menu-hover-fundo,var(--menu-fundo,var(--primary)));border-color:var(--menu-hover-borda,var(--menu-borda,transparent))}' +
            '.menu-efeito-sublinhado .section-menu-list a:hover{text-decoration:underline;text-underline-offset:3px}' +
            '.menu-efeito-elevar .section-menu-list a:hover{transform:translateY(-2px)}' +
            '.menu-efeito-sombra .section-menu-list a:hover{box-shadow:0 6px 16px rgba(15,23,42,.22)}' +
            '@media(max-width:640px){.sec{padding:44px 0}.sec--hero{padding:64px 0}.page{padding:0 18px}.site-menu{padding:14px 18px;justify-content:flex-start}.site-nav-list{gap:2px 14px}.site-nav-list a{font-size:.9rem}.section-menu-list{padding:8px 18px}.blk-img-texto{display:block}.blk-img-texto-conteudo{margin-top:14px}.blk-img-lado{margin-top:14px}.blk-link-lado{flex-direction:column;align-items:flex-start;gap:10px}.blk-link-lado-texto{flex:0 0 auto;width:100%}}' +
            /* Fundo personalizado: o texto se ajusta ao contraste da cor escolhida. */
            '.sec--fundo-escuro{color:#f8fafc}' +
            '.sec--fundo-escuro .sec-title,.sec--fundo-escuro .blk--titulo h2,.sec--fundo-escuro .blk--titulo h3,.sec--fundo-escuro .blk--titulo h4{color:#fff}' +
            '.sec--fundo-escuro .sec-sub,.sec--fundo-escuro .blk--imagem figcaption{color:rgba(248,250,252,.82)}' +
            '.sec--fundo-escuro .blk--texto,.sec--fundo-escuro .blk--lista,.sec--fundo-escuro .blk--citacao,.sec--fundo-escuro .blk--imagem-texto .blk-img-texto-conteudo{color:#f8fafc}' +
            '.sec--fundo-escuro a,.sec--fundo-escuro .blk-rich a{color:#93c5fd}' +
            '.sec--fundo-escuro .blk--citacao{background:rgba(255,255,255,.12);border-left-color:rgba(255,255,255,.7)}' +
            '.sec--fundo-escuro .blk--link .btn{background:#fff;color:#0f172a}' +
            '.sec--fundo-escuro .richtext-btn{background:#fff;color:#0f172a}' +
            '.sec--fundo-escuro .blk--link .btn--link{background:none;color:#fff}' +
            '.sec--fundo-escuro .blk-divisor{border-top-color:rgba(255,255,255,.28)}' +
            '.sec--fundo-escuro .blk--imagem .img-ampliar,.sec--fundo-escuro .blk-img-lado .img-ampliar{color:#fff}' +
            '.sec--fundo-claro{color:#1e293b}' +
            '.sec--fundo-claro .sec-title,.sec--fundo-claro .blk--titulo h2,.sec--fundo-claro .blk--titulo h3,.sec--fundo-claro .blk--titulo h4{color:#0f172a}' +
            '.sec--fundo-claro .sec-sub,.sec--fundo-claro .blk--imagem figcaption{color:rgba(15,23,42,.75)}' +
            '.sec--fundo-claro .blk--texto,.sec--fundo-claro .blk--lista,.sec--fundo-claro .blk--citacao,.sec--fundo-claro .blk--imagem-texto .blk-img-texto-conteudo{color:#1e293b}' +
            '.sec--fundo-claro .blk--citacao{background:rgba(15,23,42,.06);border-left-color:var(--primary)}' +
            '.sec--fundo-claro .blk--link .btn{background:var(--primary);color:#fff}' +
            '.sec--fundo-claro .richtext-btn{background:var(--primary);color:#fff}' +
            '.sec--fundo-claro .blk--link .btn--link{background:none;color:var(--primary)}' +
            '.sec--fundo-claro .blk--imagem .img-ampliar,.sec--fundo-claro .blk-img-lado .img-ampliar{color:var(--primary)}' +
            '.sec--fundo-escuro .sec-dobra-btn{background:rgba(30,41,59,.92);border-color:rgba(255,255,255,.3);color:#f8fafc;box-shadow:none}' +
            '.sec--fundo-escuro .sec-dobra-btn:hover{color:#fff;border-color:#fff}' +
            '.sec--fundo-claro .sec-dobra-btn{background:rgba(255,255,255,.94);border-color:rgba(15,23,42,.18);color:#0f172a;box-shadow:0 2px 8px rgba(15,23,42,.08)}' +
            '.sec--fundo-claro .sec-dobra-btn:hover{color:var(--primary)}' +
            '@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}' +
            '@media print{body{background:#fff}.sec{break-inside:avoid}.section-menu{display:none}' +
            '.sec-dobra-btn{display:none!important}' +
            '.sec-dobra:not([open])>.sec-dobra-conteudo{display:block!important}' +
            '.sec-dobra:not([open])>::details-content{content-visibility:visible!important}' +
            '.blk-ator::details-content{content-visibility:visible!important}' +
            '.blk-ator:not([open]) .blk-ator-corpo{display:flex!important}' +
            '.blk-ator-toggle,.blk-ator-preview,.blk-ator-previews{display:none!important}}';
    }

    function arquivosDoSite(paginas) {
        const lista = paginas || (estado ? estado.paginas : []) || [];
        const mapa = {};
        const usados = new Set();
        lista.forEach(function (pg, indice) {
            const base = slugify(pg.slug || pg.nome) || 'pagina';
            let slug = base;
            let n = 2;
            // index.html fica reservado para a cópia da primeira página no ZIP.
            // Uma página posterior com slug "index" vira index-2.html para não
            // sobrescrever essa cópia.
            if (indice > 0 && slug === 'index') slug = base + '-' + n++;
            while (usados.has(slug)) {
                slug = base + '-' + n;
                n += 1;
            }
            usados.add(slug);
            mapa[pg.id] = slug + '.html';
        });
        return mapa;
    }

    function menuExportHTML(pg, arquivos) {
        const itens = menuItensVisiveis();
        if (!itens.length) return '';
        const mapa = arquivos || {};
        const titulo = estado.menu && estado.menu.titulo ? estado.menu.titulo : '';
        const primeiro = itens[0] ? paginaPorId(itens[0].paginaId) : null;
        let html = '<header class="site-menu">';
        if (titulo) {
            const href = primeiro ? (mapa[primeiro.id] || (primeiro.slug + '.html')) : '#';
            html += '<a class="site-brand" href="' + esc(href) + '">' + esc(titulo) + '</a>';
        }
        html += '<nav class="site-nav" aria-label="Páginas do site"><ul class="site-nav-list">';
        itens.forEach(function (item) {
            const p = paginaPorId(item.paginaId);
            if (!p) return;
            const href = mapa[p.id] || (p.slug + '.html');
            const rotulo = item.texto || p.nome;
            const atual = pg && p.id === pg.id;
            html += '<li><a href="' + esc(href) + '"' + (atual ? ' aria-current="page"' : '') + '>' + esc(rotulo) + '</a></li>';
        });
        html += '</ul></nav></header>';
        return html;
    }

    function menuSecoesExportHTML(pg) {
        const itens = menuSecoesVisiveis(pg);
        if (!itens.length) return '';
        const classes = classesMenuSecoes(pg.menuSecoes && pg.menuSecoes.estilo);
        let html = '<nav class="section-menu ' + classes.html + '"' + estiloMenuSecoesAttr(pg.menuSecoes && pg.menuSecoes.estilo) + ' aria-label="Seções da página"><ul class="section-menu-list">';
        itens.forEach(function (item) {
            const sec = (pg.secoes || []).find(function (s) { return s.id === item.secaoId; });
            if (!sec) return;
            const ancora = sec.ancora || sec.id;
            const rotulo = item.texto || rotuloSecaoPadrao(pg, sec);
            html += '<li><a href="#' + esc(ancora) + '">' + esc(rotulo) + '</a></li>';
        });
        html += '</ul></nav>';
        return html;
    }

    function htmlDaPagina(pg, arquivos) {
        if (!pg) return '';
        const titulo = pg.seo.titulo ? pg.seo.titulo : pg.nome;
        const descricao = pg.seo.descricao || '';
        const secoes = pg.secoes.length ? pg.secoes.map(function (sec) {
            return secaoExportHTML(sec, pg.secoesExpandidas === true);
        }).join('') : '<section class="sec"><p class="blk blk--texto">Esta página ainda está vazia.</p></section>';
        const menu = menuExportHTML(pg, arquivos);
        const menuSecoes = menuSecoesExportHTML(pg);
        return '<!DOCTYPE html>\n<html lang="pt-BR">\n<head>\n' +
            '<meta charset="utf-8">\n' +
            '<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: https: http:; style-src \'unsafe-inline\'; frame-src https://www.youtube.com https://player.vimeo.com; base-uri \'none\'; form-action \'none\'; object-src \'none\'">\n' +
            '<meta name="referrer" content="strict-origin-when-cross-origin">\n' +
            '<meta name="color-scheme" content="light">\n' +
            '<title>' + esc(titulo) + '</title>\n' +
            (descricao ? '<meta name="description" content="' + esc(descricao) + '">\n' : '') +
            '<style>' + cssExportacao(pg) + '</style>\n' +
            '</head>\n<body>\n' + (menu ? menu + '\n' : '') + (menuSecoes ? menuSecoes + '\n' : '') + '<main class="page">\n' + secoes + '\n</main>\n</body>\n</html>\n';
    }

    function baixarArquivo(nome, conteudo, tipo) {
        try {
            const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo || 'text/html;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = nome;
            a.rel = 'noopener';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
            return true;
        } catch (erro) {
            console.error('APB:', erro);
            toast('Não foi possível iniciar o download. Verifique as permissões do navegador.', 'erro', 6000);
            return false;
        }
    }

    function nomeArquivoSeguro(base, extensao) {
        const nome = (slugify(base) || 'pagina').slice(0, 60);
        return nome + '.' + extensao;
    }

    function exportarPaginaHTML(pg) {
        flushEdicao();
        flushInsp();
        if (!pg) { toast('Nenhuma página para exportar.', 'aviso'); return; }
        const arquivos = arquivosDoSite();
        const html = htmlDaPagina(pg, arquivos);
        if (!html) { toast('Não foi possível montar a página.', 'erro'); return; }
        const nome = arquivos[pg.id] || nomeArquivoSeguro(pg.slug || pg.nome, 'html');
        if (baixarArquivo(nome, html, 'text/html;charset=utf-8')) {
            toast('Página exportada: ' + nome, 'ok', 5000);
        }
    }

    function exportarProjetoJSON() {
        flushEdicao();
        flushInsp();
        const pacote = { app: 'construtor-de-paginas', versao: VERSAO, exportadoEm: agora(), estado: estado };
        const data = agora().slice(0, 10);
        if (baixarArquivo('projeto-' + data + '.json', JSON.stringify(pacote, null, 2), 'application/json;charset=utf-8')) {
            toast('Projeto exportado em JSON.', 'ok');
        }
    }

    function abrirImportacaoJSON() {
        if (refs.jsonInput) {
            refs.jsonInput.value = '';
            refs.jsonInput.click();
        }
    }

    function deduplicarSlugs() {
        const usados = new Set();
        estado.paginas.forEach(function (p) {
            let base = slugify(p.slug || p.nome) || 'pagina';
            let s = base;
            let n = 2;
            while (usados.has(s)) {
                s = base + '-' + n;
                n += 1;
            }
            p.slug = s;
            usados.add(s);
        });
    }

    function importarProjetoDeArquivo(file) {
        if (!file) return;
        if (file.size > 30 * 1024 * 1024) {
            toast('O arquivo é grande demais para importar.', 'erro');
            return;
        }
        const leitor = new FileReader();
        leitor.onerror = function () { toast('Não foi possível ler o arquivo.', 'erro'); };
        leitor.onload = function () {
            let bruto = null;
            try { bruto = JSON.parse(String(leitor.result || '')); } catch (erro) { bruto = null; }
            const valido = bruto ? normalizarProjeto(bruto) : null;
            if (!valido) {
                toast('Arquivo inválido. Selecione um projeto exportado pelo construtor.', 'erro', 6000);
                return;
            }
            const totalSecoes = valido.paginas.reduce(function (soma, p) { return soma + p.secoes.length; }, 0);
            confirmar('Importar este projeto?', 'O projeto tem ' + valido.paginas.length + ' página(s) e ' + totalSecoes + ' seção(ões). O conteúdo atual será substituído (você poderá desfazer).', 'Importar', true).then(function (ok) {
                if (!ok) return;
                registrar(function () {
                    estado = valido;
                    deduplicarSlugs();
                    selecao = { tipo: 'pagina', id: null };
                });
                salvarLocal(true);
                toast('Projeto importado.', 'ok', 5000);
            });
        };
        leitor.readAsText(file, 'utf-8');
    }

    function leiaMeDoSite() {
        return 'Site gerado pelo construtor de páginas\n' +
            '===================================\n\n' +
            'Como publicar\n' +
            '- Envie todos os arquivos .html e este leia-me.txt para qualquer hospedagem estática.\n' +
            '- Abra index.html para ver a primeira página.\n' +
            '- Cada página é um arquivo separado e não depende de servidor, banco de dados ou scripts.\n' +
            '- O menu do topo é gerado automaticamente e aponta para as páginas marcadas no painel "Página" do construtor.\n' +
            '- O menu de seções fica logo abaixo e leva direto a cada seção da página; também é configurado no painel "Página".\n\n' +
            'Segurança\n' +
            '- Os arquivos HTML exportados não contêm JavaScript e usam uma política de segurança (CSP) que bloqueia scripts, formulários e plugins.\n' +
            '- Imagens enviadas do computador ficam embutidas no próprio HTML.\n' +
            '- Imagens por endereço externo precisam de internet para aparecer.\n\n' +
            'Editar depois\n' +
            '- Use o arquivo projeto.json para reimportar tudo no construtor (Exportar → Importar projeto).\n';
    }

    function exportarSiteSemZip(paginas) {
        toast('Compactador indisponível. Os arquivos serão baixados um a um, aguarde.', 'aviso', 6000);
        const arquivos = arquivosDoSite(paginas);
        paginas.forEach(function (pg, i) {
            setTimeout(function () {
                baixarArquivo(arquivos[pg.id] || nomeArquivoSeguro(pg.slug || pg.nome, 'html'), htmlDaPagina(pg, arquivos), 'text/html;charset=utf-8');
            }, i * 700);
        });
        setTimeout(function () {
            baixarArquivo('leia-me.txt', leiaMeDoSite(), 'text/plain;charset=utf-8');
        }, paginas.length * 700 + 400);
    }

    function exportarSiteZIP() {
        flushEdicao();
        flushInsp();
        if (!estado || !estado.paginas.length) return;
        const paginas = estado.paginas.slice();
        if (typeof JSZip === 'undefined') {
            exportarSiteSemZip(paginas);
            return;
        }
        let zip;
        try { zip = new JSZip(); } catch (erro) { exportarSiteSemZip(paginas); return; }
        const arquivos = arquivosDoSite(paginas);
        paginas.forEach(function (pg, i) {
            const nome = arquivos[pg.id] || nomeArquivoSeguro(pg.slug || pg.nome, 'html');
            zip.file(nome, htmlDaPagina(pg, arquivos));
            if (i === 0) zip.file('index.html', htmlDaPagina(pg, arquivos));
        });
        const pacote = { app: 'construtor-de-paginas', versao: VERSAO, exportadoEm: agora(), estado: estado };
        zip.file('projeto.json', JSON.stringify(pacote, null, 2));
        zip.file('leia-me.txt', leiaMeDoSite());
        toast('Gerando o pacote do site...', 'ok', 2500);
        zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } }).then(function (blob) {
            if (baixarArquivo('site-' + agora().slice(0, 10) + '.zip', blob, 'application/zip')) {
                toast('Site exportado em ZIP com ' + paginas.length + ' página(s).', 'ok', 5000);
            }
        }).catch(function (erro) {
            console.error('APB:', erro);
            exportarSiteSemZip(paginas);
        });
    }

    let iniciado = false;

    function registrarFalhaInicio(erro) {
        let pagina = '';
        try { pagina = location.href; } catch (e) { pagina = ''; }
        window.__apbErroInicio = {
            mensagem: erro && erro.message ? erro.message : String(erro),
            nome: erro && erro.name ? String(erro.name) : 'Error',
            filename: erro && erro.fileName ? String(erro.fileName) : pagina,
            lineno: erro && erro.lineNumber ? Number(erro.lineNumber) : 0,
            colno: erro && erro.columnNumber ? Number(erro.columnNumber) : 0,
            pilha: erro && erro.stack ? String(erro.stack) : '',
            sintaxe: !!(erro && (erro.name === 'SyntaxError' || /SyntaxError/.test(String(erro.message || '')))),
            tipo: 'inicializacao',
            origem: 'documento',
            em: new Date().toISOString()
        };
        try { console.error('APB: falha ao iniciar o construtor.', erro); } catch (e) { /* console indisponível */ }
        try { document.dispatchEvent(new CustomEvent('apb-falha')); } catch (e) { /* sem CustomEvent */ }
    }

    function iniciar() {
        if (iniciado) return;
        iniciado = true;
        try {
            montarUI();
            atualizarIndicadorBuild();
            try { document.dispatchEvent(new CustomEvent('apb-iniciando')); } catch (e) { /* sem CustomEvent */ }
            carregarProjeto();
            instalarEventos();
            injetarBotaoNav();
            garantirSelecaoValida();
            renderTudo();
            window.APB = {
                versao: VERSAO,
                abrir: abrir,
                fechar: fechar,
                estado: function () { return estado; },
                pagina: paginaAtual,
                exportarHTML: function (indice) {
                    const pg = typeof indice === 'number' ? estado.paginas[indice] : paginaAtual();
                    return htmlDaPagina(pg, arquivosDoSite());
                },
                exportarJSON: function () { return JSON.stringify(estado); },
                salvar: function () { return salvarLocal(true); },
                render: renderTudo
            };
            try { document.dispatchEvent(new CustomEvent('apb-pronto')); } catch (e) { /* sem CustomEvent */ }
            if (window.__apbQuerAbrir) {
                window.__apbQuerAbrir = false;
                try { abrir(); } catch (erro) { registrarFalhaInicio(erro); }
            }
        } catch (erro) {
            registrarFalhaInicio(erro);
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();

    setTimeout(function () {
        if (typeof window.APB === 'undefined' && !window.__apbErroInicio) {
            iniciado = false;
            iniciar();
        }
    }, 3000);
})();
