/* Painel executivo · casca pública. Não contém dados: o conteúdo vem do servidor depois do e-mail + palavra-passe.
   Endereço: .../portal/painel/?d=<código>. Prévia local: ?local=1 lê conteudo/conteudo.json desta pasta (ignorada pelo git). */
"use strict";

const API = "https://zxrpkorjfojnzgcgxwvi.supabase.co/functions/v1/pe2027";
const QS = new URLSearchParams(location.search);
const LOCAL = QS.has("local");
const DOC = QS.get("d") || "";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nf = (v, c = 0) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
let C = null;

/* ---------------- sessão ---------------- */
const S = (() => {
  const CH = "painel.sessao." + DOC;
  let s = null;
  try { s = JSON.parse(localStorage.getItem(CH) || "null"); } catch (e) { s = null; }
  if (s && (!s.token || new Date(s.expira_em) < new Date())) s = null;
  return {
    token: () => s && s.token, email: () => s && s.email,
    guardar(v) { s = v; try { localStorage.setItem(CH, JSON.stringify(v)); } catch (e) {} },
    sair() { s = null; try { localStorage.removeItem(CH); } catch (e) {} },
  };
})();
class SemSessao extends Error {}
async function api(rota, corpo = {}) {
  const r = await fetch(API + "/" + rota, { method: "POST", body: JSON.stringify({ ...corpo, token: S.token() }), cache: "no-store" });
  let d = {}; try { d = await r.json(); } catch (e) {}
  if (r.status === 401 && rota !== "entrar") { S.sair(); throw new SemSessao(d.erro || "Sessão expirada."); }
  if (!r.ok) { const e = new Error(d.erro || "HTTP " + r.status); e.status = r.status; throw e; }
  return d;
}

/* ---------------- telemetria ----------------
   Fila com id por evento (dedup no servidor), envio em lote a cada 30 s e ao sair da aba. Nunca trava a página. */
const T = (() => {
  const sessao = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now());
  const fila = [];
  let destino = null, ultimoMov = Date.now(), visivel = !document.hidden;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ Math.random() * 16 >> c / 4).toString(16)));
  function evento(tipo, dados = {}) {
    try {
      fila.push({ id: uid(), tipo, v: 1, ts: new Date().toISOString(), sessao, rota: location.hash || "#/", ...dados });
      if (fila.length >= 20) enviar();
    } catch (e) {}
  }
  async function enviar(final = false) {
    if (!destino || !fila.length || !S.token()) return;
    const lote = fila.splice(0, 200);
    try {
      const corpo = JSON.stringify({ token: S.token(), eventos: lote });
      if (final && navigator.sendBeacon) { if (!navigator.sendBeacon(destino, corpo)) throw new Error("beacon"); }
      else { const r = await fetch(destino, { method: "POST", body: corpo, keepalive: corpo.length < 60000 }); if (r.status >= 500) throw new Error("HTTP " + r.status); }
    } catch (e) { if (fila.length < 500) fila.unshift(...lote); }
  }
  ["mousemove", "keydown", "scroll", "touchstart", "wheel"].forEach(ev => addEventListener(ev, () => { ultimoMov = Date.now(); }, { passive: true, capture: true }));
  document.addEventListener("visibilitychange", () => { visivel = !document.hidden; if (!visivel) { Sec.fechar(); enviar(true); } });
  setInterval(() => { if (visivel && Date.now() - ultimoMov < 60000) evento("tempo_ativo", { segundos: 15 }); }, 15000);
  setInterval(() => enviar(), 30000);
  addEventListener("pagehide", () => { Sec.fechar(); enviar(true); });
  return { evento, configurar: d => { destino = d; enviar(); }, sessao, fila, ativo: () => visivel && Date.now() - ultimoMov < 60000 };
})();
addEventListener("error", e => T.evento("erro", { mensagem: String(e.message).slice(0, 200) }));

/* Seções lidas: tempo com a seção visível (≥ 3 s conta), por módulo. */
const Sec = (() => {
  let obs = null, mod = null;
  const vis = new Map(); // id -> início da visibilidade
  const acum = new Map(); // id -> segundos
  function somar(id) { const t0 = vis.get(id); if (t0) { acum.set(id, (acum.get(id) || 0) + (Date.now() - t0) / 1000); vis.delete(id); } }
  function observar(modulo, raiz, secoes) {
    fechar(); mod = modulo;
    obs = new IntersectionObserver(ents => {
      ents.forEach(e => {
        const id = e.target.dataset.sec;
        if (e.isIntersecting && e.intersectionRatio > 0.25) { if (!vis.has(id)) vis.set(id, Date.now()); }
        else somar(id);
        if (e.isIntersecting && e.intersectionRatio > 0.25) $$(".folha nav a").forEach(a => a.classList.toggle("on", a.dataset.ir === id));
      });
    }, { root: raiz, threshold: [0, 0.25, 0.6] });
    secoes.forEach(s => obs.observe(s));
  }
  function fechar() {
    if (!obs) return;
    [...vis.keys()].forEach(somar);
    acum.forEach((s, id) => { if (s >= 3) T.evento("secao_vista", { modulo: mod, secao: id, segundos: Math.round(s) }); });
    acum.clear(); obs.disconnect(); obs = null;
  }
  return { observar, fechar };
})();

/* ---------------- gráficos (SVG simples, rótulos diretos, título nativo no hover) ---------------- */
const G = {
  barras_h(g) {
    const W = 250, lh = 21, L = 96, max = Math.max(...g.itens.map(i => i.valor)), H = g.itens.length * lh;
    const bars = g.itens.map((it, k) => {
      const w = Math.max(2, (W - L - 40) * it.valor / max), y = k * lh;
      return `<g><title>${esc(it.rotulo)}: ${nf(it.valor)} t</title>
        <text x="${L - 6}" y="${y + 14}" text-anchor="end">${esc(it.rotulo)}</text>
        <rect class="${it.destaque ? "neg" : "base"}" x="${L}" y="${y + 4}" width="${w}" height="13" rx="2"/>
        <text class="v" x="${L + w + 5}" y="${y + 14}">${nf(it.valor)}</text></g>`;
    }).join("");
    return `<svg class="g" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(g.titulo)}">${bars}</svg>
      <div class="leg"><span><i style="background:var(--neg)"></i>com falha nossa</span><span><i style="background:var(--base)"></i>outros motivos</span></div>`;
  },
  tri_meta(g) {
    const W = 250, H = 112, b = 94, min = 300, max = 520, y = v => b - (v - min) / (max - min) * (b - 14);
    const cw = W / g.itens.length;
    const els = g.itens.map((it, k) => {
      const x = k * cw + cw * 0.22, w = cw * 0.56, abaixo = it.projecao < it.meta;
      return `<g><title>${esc(it.rotulo)}: projeção ${nf(it.projecao)} · meta ${nf(it.meta)} t/mês</title>
        <rect class="${abaixo ? "neg" : "pos"}" x="${x}" y="${y(it.projecao)}" width="${w}" height="${b - y(it.projecao)}" rx="3"/>
        <line class="meta" x1="${x - 5}" x2="${x + w + 5}" y1="${y(it.meta)}" y2="${y(it.meta)}"/>
        <text class="v" x="${x + w / 2}" y="${Math.min(y(it.projecao), y(it.meta)) - 5}" text-anchor="middle">${nf(it.projecao)}</text>
        <text x="${x + w / 2}" y="${b + 14}" text-anchor="middle">${esc(it.rotulo)}</text></g>`;
    }).join("");
    return `<svg class="g" viewBox="0 0 ${W} ${H + 4}" role="img" aria-label="${esc(g.titulo)}"><line class="eixo" x1="0" x2="${W}" y1="${b}" y2="${b}"/>${els}</svg>
      <div class="leg"><span><i style="background:var(--pos)"></i>projeção</span><span><i class="tick"></i>meta</span><span><i style="background:var(--neg)"></i>abaixo da meta</span></div>`;
  },
  linha(g) {
    const W = 250, H = 104, b = 86, max = 100, n = g.itens.length, x = k => 8 + k * (W - 30) / (n - 1), y = v => b - v / max * (b - 12);
    const pts = g.itens.map((it, k) => `${x(k)},${y(it.valor)}`).join(" ");
    const marcos = [0, 2, 5, 11].map(k => `<circle cx="${x(k)}" cy="${y(g.itens[k].valor)}" r="3.5" fill="var(--pos)" stroke="var(--surface)" stroke-width="2"/>
      <text class="v" x="${x(k)}" y="${y(g.itens[k].valor) - 8}" text-anchor="middle">${nf(g.itens[k].valor)}</text>`).join("");
    const meses = g.itens.map((it, k) => k % 2 === 0 ? `<text x="${x(k)}" y="${b + 14}" text-anchor="middle">${esc(it.rotulo)}</text>` : "").join("");
    const hits = g.itens.map((it, k) => `<rect x="${x(k) - 11}" y="0" width="22" height="${b}" fill="transparent"><title>${esc(it.rotulo)}: ${nf(it.valor)} t/mês</title></rect>`).join("");
    return `<svg class="g" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(g.titulo)}"><line class="eixo" x1="0" x2="${W}" y1="${b}" y2="${b}"/>
      <polyline class="linha" points="${pts}"/>${marcos}${meses}${hits}</svg>`;
  },
  tri_faixa(g) {
    const W = 250, H = 112, b = 94, max = 90, y = v => b - v / max * (b - 14), cw = W / g.itens.length;
    const els = g.itens.map((it, k) => {
      const x = k * cw + cw * 0.22, w = cw * 0.56;
      return `<g><title>${esc(it.rotulo)}: piso ${it.piso} · ponderada ${it.ponderada} · teto ${it.teto} t</title>
        ${it.teto > it.ponderada ? `<rect class="teto" x="${x}" y="${y(it.teto)}" width="${w}" height="${y(it.ponderada) - y(it.teto)}" rx="2"/>` : ""}
        ${it.ponderada > it.piso ? `<rect class="possoft" x="${x}" y="${y(it.ponderada)}" width="${w}" height="${y(it.piso) - y(it.ponderada)}"/>` : ""}
        <rect class="pos" x="${x}" y="${y(it.piso)}" width="${w}" height="${b - y(it.piso)}" rx="2"/>
        <text class="v" x="${x + w / 2}" y="${y(it.teto) - 5}" text-anchor="middle">${it.ponderada}</text>
        <text x="${x + w / 2}" y="${b + 14}" text-anchor="middle">${esc(it.rotulo)}</text></g>`;
    }).join("");
    return `<svg class="g" viewBox="0 0 ${W} ${H + 4}" role="img" aria-label="${esc(g.titulo)}"><line class="eixo" x1="0" x2="${W}" y1="${b}" y2="${b}"/>${els}</svg>
      <div class="leg"><span><i style="background:var(--pos)"></i>piso</span><span><i style="background:var(--pos-soft)"></i>até a ponderada</span><span><i class="tr"></i>até o teto</span></div>`;
  },
};
const pillTipo = t => `<span class="pill ${esc(String(t).split(/[\s×]/)[0])}">${esc(t)}</span>`;

/* ---------------- telas ---------------- */
function app() { return $("#app"); }

function telaPainel() {
  const s = C.sintese;
  app().innerHTML = `
  <div class="casca" id="casca">
    <div class="principal" id="principal" tabindex="-1">
      <header class="topo">
        <div class="marca">${esc(C.empresa)} <span>· ${esc(C.titulo)}</span></div>
        <div class="esp"></div>
        <a class="lk" data-ir-pend>Pendências e fontes</a>
        <span class="quem">${esc(S.email() || "prévia local")}</span>
        <a class="lk" data-sair>Sair</a>
      </header>
      <div class="conteudo">
        <section class="sintese" aria-label="Síntese e decisões">
          <div>
            <div class="eyebrow">${esc(s.eyebrow)}</div>
            <h1>${esc(s.manchete)}</h1>
            <p class="txt">${esc(s.texto)}</p>
            <div class="kpis">${s.kpis.map(k => `<div class="kpi"><span class="v">${esc(k.valor)}</span><span class="u">${esc(k.unidade)}</span>
              <div class="r">${esc(k.rotulo)}</div>${pillTipo(k.tipo)}</div>`).join("")}</div>
          </div>
          <div class="decisoes"><h2>Decisões pedidas à diretoria</h2>
            <ol>${s.decisoes.map(d => `<li><div>${esc(d.texto)}<small>${esc(d.porque)}</small></div></li>`).join("")}</ol></div>
        </section>
        <div class="titulo-bloco"><h2>Os módulos do plano</h2><span>clique em “Ver completo” para abrir a informação inteira</span></div>
        <div class="cards">${C.modulos.map(cardHTML).join("")}</div>
        <div class="titulo-bloco" id="pendencias"><h2>Pendências e conflitos entre fontes</h2><span>o que ainda não está fechado, e qual número o plano adotou</span></div>
        <div class="segunda">
          <div class="mkt"><div class="eyebrow">${esc(C.marketing.numero)} · ${esc(C.marketing.nome)}</div>
            <h3>${esc(C.marketing.titulo)}</h3><p>${esc(C.marketing.texto)}</p>
            <button class="btn" data-abrir="marketing">Ver o que já existe →</button></div>
          <div class="pend"><table><thead><tr><th>Tema</th><th>O que diverge ou falta</th><th>O que o plano adotou</th></tr></thead>
            <tbody>${C.pendencias.map(p => `<tr><td>${esc(p.tema)}</td><td>${esc(p.conflito)}</td><td>${esc(p.adotado)}</td></tr>`).join("")}</tbody></table></div>
        </div>
        <ul class="fontes">${C.fontes.map(f => `<li>${esc(f)}</li>`).join("")}</ul>
        <p class="rodape">Versão dos dados: ${esc(C.versao)} · Realizado = já aconteceu · Meta = compromisso · Projeção = cálculo do plano · Cenário = hipótese (piso/teto).</p>
      </div>
    </div>
    ${chatHTML()}
    <button class="btn pri abre-chat" data-chat-abrir>Pergunte ao plano</button>
  </div>`;
  ligarCards(); ligarChat();
  T.evento("tela_vista", { tela: "painel" });
}

function cardHTML(m) {
  const g = G[m.grafico.tipo] ? G[m.grafico.tipo](m.grafico) : "";
  return `<article class="card" data-card="${esc(m.id)}">
    <div class="cab"><span class="nome">${esc(m.numero)} · ${esc(m.nome)}</span>${pillTipo(m.tipo_numero)}</div>
    <h3>${esc(m.titulo)}</h3>
    <div class="perg">${esc(m.pergunta)}</div>
    <div class="graf"><div class="gt">${esc(m.grafico.titulo)}</div>${g}</div>
    <blockquote>“${esc(m.citacao.texto)}”<cite>${esc(m.citacao.autor)}</cite></blockquote>
    <ul>${m.constatacoes.map(c => `<li>${esc(c)}</li>`).join("")}</ul>
    <div class="pe"><button class="btn pri" data-abrir="${esc(m.id)}">Ver completo →</button></div>
  </article>`;
}

function ligarCards() {
  const raiz = $("#principal"), tempos = new Map(), vistos = new Set();
  const obs = new IntersectionObserver(ents => ents.forEach(e => {
    const id = e.target.dataset.card || "pendencias";
    if (e.isIntersecting) {
      if (!tempos.has(id)) tempos.set(id, setTimeout(() => {
        if (vistos.has(id)) return; vistos.add(id);
        T.evento(id === "pendencias" ? "pendencias_vistas" : "card_visto", { modulo: id });
      }, id === "pendencias" ? 3000 : 2000));
    } else { clearTimeout(tempos.get(id)); tempos.delete(id); }
  }), { root: raiz, threshold: 0.5 });
  $$("[data-card]").forEach(c => obs.observe(c));
  const p = $(".pend"); if (p) { p.dataset.card = ""; obs.observe(p); }
}

/* ---------------- módulo completo ---------------- */
let aberto = null, abertoEm = 0;
function modulo(id) { return id === "marketing" ? C.marketing : C.modulos.find(m => m.id === id); }
function abrirModulo(id, origem = "card") {
  const m = modulo(id); if (!m) return;
  fecharModulo(true);
  aberto = id; abertoEm = Date.now();
  if (location.hash !== "#/m/" + id) history.pushState(null, "", "#/m/" + id);
  const f = document.createElement("div");
  f.className = "folha"; f.setAttribute("role", "dialog"); f.setAttribute("aria-label", m.nome);
  f.innerHTML = `<div class="fcab"><div><div class="eyebrow">${esc(m.numero)} · ${esc(m.nome)}</div><h2>${esc(m.titulo)}</h2></div>
      <div class="esp"></div><button class="btn" data-fechar>✕ Fechar <span class="mono" style="color:var(--muted);font-size:11px">Esc</span></button></div>
    <div class="corpo"><nav aria-label="Seções">${m.secoes.map(s => `<a data-ir="${esc(s.id)}">${esc(s.titulo)}</a>`).join("")}</nav>
      <div class="txt" tabindex="-1">${m.secoes.map(s => `<section data-sec="${esc(s.id)}" id="s-${esc(s.id)}"><h3>${esc(s.titulo)}</h3>${s.html}</section>`).join("")}</div></div>`;
  $("#casca").appendChild(f);
  const txt = $(".txt", f); txt.focus({ preventScroll: true });
  $$("nav a", f).forEach(a => a.onclick = () => { const alvo = $("#s-" + a.dataset.ir, f); if (alvo) txt.scrollTo({ top: alvo.offsetTop - 8 }); });
  $("[data-fechar]", f).onclick = () => { fecharModulo(); };
  Sec.observar(id, txt, $$("section", f));
  T.evento("modulo_aberto", { modulo: id, origem });
}
function fecharModulo(silencioso) {
  const f = $(".folha"); if (!f) return;
  Sec.fechar();
  if (aberto) T.evento("modulo_fechado", { modulo: aberto, segundos: Math.round((Date.now() - abertoEm) / 1000) });
  f.remove(); aberto = null;
  if (!silencioso && location.hash.startsWith("#/m/")) history.pushState(null, "", location.pathname + location.search);
}
addEventListener("keydown", e => { if (e.key === "Escape" && $(".folha")) fecharModulo(); });
addEventListener("popstate", () => {
  const m = (location.hash.match(/^#\/m\/([\w-]+)/) || [])[1];
  if (m && C) abrirModulo(m, "voltar"); else fecharModulo(true);
});

/* ---------------- chat ---------------- */
let desde = null, enviando = false, chatMarcado = false;
function marcarChat(via) { if (chatMarcado) return; chatMarcado = true; T.evento("chat_aberto", { via }); }
function chatHTML() {
  const c = C.chat;
  return `<aside class="chat" aria-label="${esc(c.titulo)}">
    <div class="ccab"><h2>${esc(c.titulo)}</h2><button class="x" data-chat-nova title="Nova conversa">↺</button><button class="x" data-chat-fechar title="Recolher">→</button></div>
    <div class="instr">${esc(c.instrucao)}</div>
    <div class="exs">${c.exemplos.map(e => `<button type="button" data-ex>${esc(e)}</button>`).join("")}</div>
    <div class="conv" id="conv" aria-live="polite"><p class="vazio">Escolha uma pergunta acima ou escreva a sua.</p></div>
    <form id="fp"><textarea id="pq" rows="2" maxlength="500" placeholder="Ex.: quanto a Expedição responde da perda?"></textarea>
      <div class="linha"><small id="rest">Enter envia · Shift+Enter quebra a linha</small><button class="btn pri" type="submit">Perguntar</button></div></form>
  </aside>`;
}
function textoHTML(t) { return String(t || "").split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join(""); }
function respostaHTML(r) {
  const [mod, tipo] = String(r.lente || `${r.modulo || ""} · ${r.tipo_numero || ""}`).split(" · ");
  const fontes = Array.isArray(r.fontes) ? r.fontes : [];
  return `<div class="msg ele"><div class="meta">${mod ? `<span class="pill">${esc(mod)}</span>` : ""}${tipo && tipo !== "não se aplica" ? pillTipo(tipo) : ""}</div>
    ${textoHTML(r.resposta)}${fontes.length ? `<div class="fontes">Fonte: ${fontes.map(esc).join(" · ")}</div>` : ""}</div>`;
}
function rolarConv() { const c = $("#conv"); c.scrollTop = c.scrollHeight; }
function ligarChat() {
  const conv = $("#conv"), pq = $("#pq"), casca = $("#casca");
  $$("[data-ex]").forEach(b => b.onclick = () => { T.evento("exemplo_clicado", { texto: b.textContent }); perguntar(b.textContent); });
  $("#fp").onsubmit = e => { e.preventDefault(); perguntar(pq.value); };
  pq.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); perguntar(pq.value); } });
  pq.addEventListener("focus", () => marcarChat("campo"));
  $("[data-chat-fechar]").onclick = () => { casca.classList.add("sem-chat"); casca.classList.remove("chat-aberto"); T.evento("chat_fechado"); };
  $("[data-chat-abrir]").onclick = () => { casca.classList.remove("sem-chat"); casca.classList.add("chat-aberto"); T.evento("chat_aberto", { via: "botao" }); setTimeout(() => pq.focus(), 50); };
  $("[data-chat-nova]").onclick = () => { desde = new Date().toISOString(); conv.innerHTML = `<p class="vazio">Nova conversa.</p>`; T.evento("cta_clicado", { cta: "nova_conversa" }); };
  if (!LOCAL) api("historico").then(r => {
    if (!r.itens || !r.itens.length) return;
    conv.innerHTML = r.itens.map(i => `<div class="msg eu">${esc(i.pergunta)}</div>${respostaHTML(i)}`).join(""); rolarConv();
  }).catch(() => {});
}
async function perguntar(q) {
  q = String(q || "").trim();
  if (q.length < 3 || enviando) return;
  const conv = $("#conv"), pq = $("#pq");
  $(".vazio", conv)?.remove();
  conv.insertAdjacentHTML("beforeend", `<div class="msg eu">${esc(q)}</div><div class="digitando" id="dig">Consultando o plano</div>`);
  pq.value = ""; rolarConv(); enviando = true;
  marcarChat("pergunta"); T.evento("pergunta_feita", { tamanho: q.length, modulo_aberto: aberto });
  try {
    const r = LOCAL ? { resposta: "Prévia local: o chat responde só na versão publicada.", modulo: "Síntese", tipo_numero: "não se aplica", fontes: [] }
      : await api("perguntar", { pergunta: q, desde, sessao: T.sessao });
    $("#dig")?.remove(); conv.insertAdjacentHTML("beforeend", respostaHTML(r));
    if (r.restantes != null && r.restantes <= 10) $("#rest").textContent = `${r.restantes} perguntas restantes hoje`;
  } catch (e) {
    $("#dig")?.remove();
    if (e instanceof SemSessao) { telaEntrada("Sua sessão expirou. Entre de novo."); return; }
    conv.insertAdjacentHTML("beforeend", `<div class="msg ele erro">${esc(e.message === "Failed to fetch" ? "Sem conexão. Tente de novo." : e.message)}</div>`);
  } finally { enviando = false; rolarConv(); }
}

/* ---------------- entrada ---------------- */
function telaEntrada(aviso = "") {
  app().innerHTML = `<div class="entrada"><form id="entrar" novalidate>
    <div class="eyebrow">Painel executivo</div>
    <h1>Entre para ver o plano</h1>
    <p>Use o seu e-mail e a palavra-passe que o Alan enviou.</p>
    <label for="em">E-mail</label><input id="em" type="email" autocomplete="email" required>
    <label for="pp">Palavra-passe</label><input id="pp" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required>
    <p class="erro" id="erro" role="alert">${esc(aviso)}</p>
    <button class="btn pri" type="submit">Entrar →</button></form></div>`;
  const f = $("#entrar"), b = $("button", f);
  $("#em").focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const email = $("#em").value.trim(), palavra = $("#pp").value.trim();
    if (!email || !palavra) { $("#erro").textContent = "Preencha o e-mail e a palavra-passe."; return; }
    b.disabled = true; b.textContent = "Entrando…"; $("#erro").textContent = "";
    try {
      const r = await api("entrar", { documento: DOC, email, palavra_passe: palavra });
      S.guardar({ token: r.token, email: r.email, expira_em: r.expira_em });
      iniciar();
    } catch (err) {
      $("#erro").textContent = err.message === "Failed to fetch" ? "Sem conexão. Verifique a internet e tente de novo." : err.message;
      b.disabled = false; b.textContent = "Entrar →";
    }
  };
}

/* ---------------- início ---------------- */
async function iniciar() {
  if (!LOCAL) {
    if (!DOC) { app().innerHTML = `<div class="estado"><div><h1>Link incompleto</h1><p>Abra o endereço completo que veio com o painel.</p></div></div>`; return; }
    if (!S.token()) { telaEntrada(); return; }
    T.configurar(API + "/eventos");
  }
  app().innerHTML = `<div class="estado"><p>Carregando…</p></div>`;
  try {
    C = LOCAL ? await (await fetch("conteudo/conteudo.json", { cache: "no-store" })).json() : await api("conteudo");
    document.title = `${C.titulo} · ${C.empresa}`;
    telaPainel();
    const m = (location.hash.match(/^#\/m\/([\w-]+)/) || [])[1];
    if (m) abrirModulo(m, "link");
  } catch (e) {
    if (e instanceof SemSessao) { telaEntrada("Sua sessão expirou. Entre de novo."); return; }
    app().innerHTML = `<div class="estado"><div><h1>Não foi possível carregar o painel</h1><p>${e.status === 404 ? "O conteúdo ainda não foi publicado." : "Verifique a conexão e tente de novo."}</p><p><button class="btn pri" onclick="location.reload()">Tentar de novo</button></p></div></div>`;
    T.evento("erro", { mensagem: "conteudo: " + e.message });
  }
}
document.addEventListener("click", e => {
  if (e.target.closest("[data-sair]")) { T.evento("sessao_fim"); S.sair(); C = null; telaEntrada(); return; }
  const ab = e.target.closest("[data-abrir]"); if (ab) { abrirModulo(ab.dataset.abrir); return; }
  if (e.target.closest("[data-ir-pend]")) { fecharModulo(); $("#pendencias")?.scrollIntoView({ behavior: "smooth", block: "start" }); T.evento("cta_clicado", { cta: "pendencias_topo" }); }
});
T.evento("sessao_inicio", { largura: innerWidth, altura: innerHeight, toque: "ontouchstart" in window });
iniciar();
