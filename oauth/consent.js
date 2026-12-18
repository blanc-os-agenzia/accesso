// BLANC OS · pilota · pagina d'ingresso (v0.3, 18/12/2026: dopo due controlli di Codex)
// Cosa fa: la persona dice chi e', vede che cosa chiede Claude, dice si' o no. Nient'altro.
// Regole: nessun pezzo preso da fuori (solo questo file), niente innerHTML, la tessera resta
// solo in memoria (mai salvata), si torna SOLO all'indirizzo di Claude scritto qui sotto.
"use strict";
(function () {
  var PROGETTO = "https://ytlarzwtlaicpmuiigil.supabase.co";
  var CHIAVE = "sb_publishable_752BEGIt-YMrd-08w2urwg_L-h5m8C1"; // chiave pubblica (fatta per stare nelle pagine); da sola non apre l'archivio
  var CLIENT_CLAUDE = "2b20280c-4776-4eec-a098-b836e4106e42";
  var RITORNO_CLAUDE = "https://claude.ai/api/mcp/auth_callback";
  var QUESTA_PAGINA = "https://blanc-os-agenzia.github.io/accesso/oauth/consent";
  var CASSETTO = "blancos.richiesta"; // numero della richiesta, email scritta e mezza chiave usa-e-getta del link: mai tessere
  var DURATA_CASSETTO_MS = 20 * 60 * 1000;
  var ATTESA_MS = 15000;
  var FORMA_RICHIESTA = /^[A-Za-z0-9_-]{8,128}$/;
  var FORMA_TESSERA = /^[A-Za-z0-9_-]{10,2000}\.[A-Za-z0-9_-]{10,4000}\.[A-Za-z0-9_-]{10,1000}$/;
  var FORMA_EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
  var FORMA_CODICE = /^[A-Za-z0-9_-]{8,200}$/;
  var FORMA_VERIFICATORE = /^[A-Za-z0-9_-]{43,128}$/;

  // Dentro una cornice (un altro sito che ci mette in una finestrella): la pagina resta chiusa.
  var daSola = false;
  try { daSola = window.top === window.self; } catch (_) { daSola = false; }
  if (!daSola) { return; }
  document.documentElement.classList.remove("chiuso");

  var tessera = null;       // solo in memoria
  var richiesta = null;     // numero della richiesta di Claude
  var ritornoPronto = null; // indirizzo di ritorno gia' controllato
  var occupato = false;

  function el(id) { return document.getElementById(id); }
  var VISTE = ["vista-attesa", "vista-niente", "vista-accesso", "vista-posta", "vista-consenso", "vista-fine"];
  function mostra(vista) {
    for (var i = 0; i < VISTE.length; i++) { el(VISTE[i]).hidden = VISTE[i] !== vista; }
  }
  function avvisa(testo) {
    var m = el("messaggio");
    m.textContent = testo || "";
    m.hidden = !testo;
  }
  function blocca(si) {
    occupato = si;
    var tasti = document.getElementsByTagName("button");
    for (var i = 0; i < tasti.length; i++) { tasti[i].disabled = si; }
  }

  function cassettoSvuota() {
    try { window.localStorage.removeItem(CASSETTO); } catch (_) { /* niente */ }
  }
  function cassettoLeggi() {
    try {
      var c = JSON.parse(window.localStorage.getItem(CASSETTO) || "null");
      if (c === null) { return null; }
      var buono = c && typeof c === "object" && typeof c.a === "string" && FORMA_RICHIESTA.test(c.a) &&
                  typeof c.t === "number" && Date.now() >= c.t && Date.now() - c.t <= DURATA_CASSETTO_MS;
      if (!buono) { cassettoSvuota(); return null; } // scaduto o strano: si butta
      return { a: c.a, t: c.t, e: typeof c.e === "string" ? c.e : "",
               v: (typeof c.v === "string" && FORMA_VERIFICATORE.test(c.v)) ? c.v : "" };
    } catch (_) { cassettoSvuota(); return null; }
  }
  function cassettoScrivi(a, e, v) {
    try { window.localStorage.setItem(CASSETTO, JSON.stringify({ a: a, t: Date.now(), e: e || "", v: v || "" })); } catch (_) { /* senza cassetto si va avanti lo stesso */ }
    window.setTimeout(function () { cassettoLeggi(); }, DURATA_CASSETTO_MS + 1000); // allo scadere si svuota da solo
  }

  function inBase64Url(byte) {
    var testo = "";
    for (var i = 0; i < byte.length; i++) { testo += String.fromCharCode(byte[i]); }
    return window.btoa(testo).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  // Mezza chiave usa-e-getta: il link della email funziona solo nel browser che l'ha chiesto.
  async function nuovaMezzaChiave() {
    var casuali = new Uint8Array(48);
    window.crypto.getRandomValues(casuali);
    var verificatore = inBase64Url(casuali);
    var impronta = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificatore));
    return { verificatore: verificatore, sfida: inBase64Url(new Uint8Array(impronta)) };
  }

  async function chiama(metodo, percorso, corpo, conTessera) {
    var controllo = new AbortController();
    var sveglia = window.setTimeout(function () { controllo.abort(); }, ATTESA_MS);
    var testate = { "apikey": CHIAVE, "Accept": "application/json" };
    if (corpo !== null) { testate["Content-Type"] = "application/json"; }
    if (conTessera) { testate["Authorization"] = "Bearer " + tessera; }
    try {
      var r = await window.fetch(PROGETTO + percorso, {
        method: metodo, headers: testate, body: corpo === null ? undefined : JSON.stringify(corpo),
        cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: controllo.signal
      });
      var dati = null;
      try { dati = await r.json(); } catch (_) { dati = null; }
      return { stato: r.status, dati: (dati && typeof dati === "object") ? dati : {} };
    } catch (_) {
      return { stato: 0, dati: {} };
    } finally {
      window.clearTimeout(sveglia);
    }
  }

  function ritornoBuono(indirizzo) {
    if (typeof indirizzo !== "string" || indirizzo.length > 4000) { return null; }
    try {
      var u = new URL(indirizzo);
      if (u.protocol !== "https:" || u.host !== "claude.ai" || u.username || u.password) { return null; }
      if (u.origin + u.pathname !== RITORNO_CLAUDE) { return null; }
      return u.href;
    } catch (_) { return null; }
  }

  function emailDellaTessera() {
    try {
      var pezzo = tessera.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      while (pezzo.length % 4) { pezzo += "="; }
      var campi = JSON.parse(decodeURIComponent(escape(window.atob(pezzo))));
      return typeof campi.email === "string" ? campi.email : "";
    } catch (_) { return ""; }
  }

  function tornaAllAccesso(testo) {
    tessera = null;
    ritornoPronto = null;
    mostra("vista-accesso");
    avvisa(testo);
  }

  // Con la tessera in mano: chiede a Supabase che cosa vuole Claude e lo fa vedere.
  async function preparaConsenso(emailAttesa) {
    mostra("vista-attesa");
    avvisa("");
    var r = await chiama("GET", "/auth/v1/oauth/authorizations/" + encodeURIComponent(richiesta), null, true);
    if (r.stato === 401 || r.stato === 403) { return tornaAllAccesso("Non sono riuscito a riconoscerti. Riprova."); }
    if (r.stato !== 200) {
      tessera = null;
      cassettoSvuota();
      mostra("vista-niente");
      return avvisa(r.stato === 0 ? "Non riesco a parlare con l'archivio. Riprova tra poco, partendo da Claude."
                                 : "Questa richiesta è scaduta. Torna su Claude e ricomincia il collegamento.");
    }
    var d = r.dati;
    var email = (d.user && typeof d.user.email === "string" && d.user.email) || emailDellaTessera();
    if (emailAttesa && email.toLowerCase() !== emailAttesa.toLowerCase()) {
      tessera = null;
      cassettoSvuota();
      mostra("vista-niente");
      return avvisa("Il link aperto non è quello chiesto da questa pagina. Non ho collegato niente.");
    }
    if (typeof d.authorization_id === "string") {
      var client = d.client && typeof d.client === "object" ? (d.client.id || d.client.client_id) : null;
      if (d.authorization_id !== richiesta || client !== CLIENT_CLAUDE || d.redirect_uri !== RITORNO_CLAUDE) {
        tessera = null;
        cassettoSvuota();
        mostra("vista-niente");
        return avvisa("Richiesta non riconosciuta: non viene da Claude. Non ho collegato niente.");
      }
      ritornoPronto = null;
    } else {
      // gia' detto si' in passato: Supabase da' subito l'indirizzo di ritorno. Si chiede lo stesso il si'.
      ritornoPronto = ritornoBuono(d.redirect_url);
      if (!ritornoPronto) {
        tessera = null;
        cassettoSvuota();
        mostra("vista-niente");
        return avvisa("Richiesta non riconosciuta. Non ho collegato niente.");
      }
    }
    el("gia-detto").hidden = !ritornoPronto;
    el("chi").textContent = email || "persona riconosciuta";
    mostra("vista-consenso");
  }

  async function decidi(si) {
    if (occupato || !tessera) { return; }
    blocca(true);
    avvisa("");
    var destinazione = null;
    if (ritornoPronto) {
      destinazione = si ? ritornoPronto : null;
    } else {
      var r = await chiama("POST", "/auth/v1/oauth/authorizations/" + encodeURIComponent(richiesta) + "/consent",
                           { action: si ? "approve" : "deny" }, true);
      if (r.stato === 200) { destinazione = ritornoBuono(r.dati.redirect_url); }
      if (r.stato !== 200 || !destinazione) {
        blocca(false);
        return avvisa(r.stato === 0 ? "Non riesco a parlare con l'archivio. Riprova."
                                   : "Non è andata. Torna su Claude e ricomincia il collegamento.");
      }
    }
    tessera = null;
    ritornoPronto = null;
    cassettoSvuota();
    if (!destinazione) {
      blocca(false);
      mostra("vista-niente");
      return avvisa("Va bene: non ho collegato niente. Puoi chiudere questa pagina.");
    }
    mostra("vista-fine");
    window.location.replace(destinazione);
  }

  async function chiediLink(evento) {
    evento.preventDefault();
    if (occupato) { return; }
    var email = el("email").value.trim();
    if (!FORMA_EMAIL.test(email)) { return avvisa("Scrivi la tua email per intero."); }
    blocca(true);
    avvisa("");
    var mezza = null;
    try { mezza = await nuovaMezzaChiave(); } catch (_) { mezza = null; }
    if (!mezza) { blocca(false); return avvisa("Questo browser non riesce a fare l'accesso sicuro. Prova con Safari o Chrome aggiornati."); }
    cassettoScrivi(richiesta, email, mezza.verificatore);
    var r = await chiama("POST", "/auth/v1/otp?redirect_to=" + encodeURIComponent(QUESTA_PAGINA),
                         { email: email, create_user: false, code_challenge: mezza.sfida, code_challenge_method: "s256" }, false);
    blocca(false);
    if (r.stato === 429) { return avvisa("Troppi tentativi. Aspetta un'ora e riprova."); }
    if (r.stato === 0) { return avvisa("Non riesco a parlare con l'archivio. Riprova tra poco."); }
    mostra("vista-posta"); // stessa schermata per tutti: la pagina non dice se l'email e' in elenco oppure no
  }

  // Ritorno dal link della email: arriva un codice usa-e-getta, che vale solo insieme alla mezza chiave di questo browser.
  async function ritornoDalLink(codice, c) {
    mostra("vista-attesa");
    richiesta = c.a;
    cassettoScrivi(c.a, "", ""); // la mezza chiave si usa una volta sola
    var r = await chiama("POST", "/auth/v1/token?grant_type=pkce", { auth_code: codice, code_verifier: c.v }, false);
    if (r.stato !== 200 || typeof r.dati.access_token !== "string" || !FORMA_TESSERA.test(r.dati.access_token)) {
      mostra("vista-accesso");
      return avvisa(r.stato === 0 ? "Non riesco a parlare con l'archivio. Riprova tra poco."
                                 : "Il link è scaduto o è già stato usato. Chiedine un altro.");
    }
    tessera = r.dati.access_token;
    await preparaConsenso(c.e);
  }

  async function entraConPassword(evento) {
    evento.preventDefault();
    if (occupato) { return; }
    var email = el("email").value.trim();
    var parola = el("password").value;
    el("password").value = "";
    if (!FORMA_EMAIL.test(email) || !parola) { return avvisa("Scrivi email e password."); }
    blocca(true);
    avvisa("");
    var r = await chiama("POST", "/auth/v1/token?grant_type=password", { email: email, password: parola }, false);
    parola = "";
    blocca(false);
    if (r.stato === 429) { return avvisa("Troppi tentativi. Aspetta qualche minuto e riprova."); }
    if (r.stato === 0) { return avvisa("Non riesco a parlare con l'archivio. Riprova tra poco."); }
    if (r.stato !== 200 || typeof r.dati.access_token !== "string" || !FORMA_TESSERA.test(r.dati.access_token)) {
      return avvisa("Email o password sbagliate.");
    }
    tessera = r.dati.access_token;
    await preparaConsenso("");
  }

  function parti() {
    el("modulo-link").addEventListener("submit", chiediLink);
    el("modulo-password").addEventListener("submit", entraConPassword);
    el("tasto-si").addEventListener("click", function () { decidi(true); });
    el("tasto-no").addEventListener("click", function () { decidi(false); });
    // Il cassetto non resta pieno: allo scadere dei 20 minuti si svuota da solo (anche a pagina lasciata aperta).
    window.setTimeout(function () { cassettoLeggi(); }, DURATA_CASSETTO_MS + 1000);
    window.addEventListener("pageshow", function () { cassettoLeggi(); });

    // 1. Quello che sta dopo il «#» non si usa mai: si toglie subito dall'indirizzo (e dalla cronologia).
    var coda = window.location.hash ? window.location.hash.slice(1) : "";
    var q = new URLSearchParams(window.location.search);
    var numero = q.get("authorization_id");
    var codice = q.get("code");
    var errore = q.get("error") || q.get("error_code");
    if (coda || codice !== null || errore) {
      try {
        window.history.replaceState(null, "", window.location.pathname +
          (numero !== null && FORMA_RICHIESTA.test(numero) ? "?authorization_id=" + numero : ""));
      } catch (_) { /* niente */ }
    }

    // 2. Richiesta nuova da Claude: il numero sta nell'indirizzo.
    if (numero !== null) {
      if (!FORMA_RICHIESTA.test(numero)) {
        mostra("vista-niente");
        return avvisa("Indirizzo non valido. Torna su Claude e ricomincia il collegamento.");
      }
      richiesta = numero;
      cassettoScrivi(richiesta, "", "");
      return mostra("vista-accesso");
    }

    // 3. Ritorno dal link della email: vale solo se QUESTO browser aveva chiesto il link.
    var c = cassettoLeggi();
    if (errore) {
      if (c) { richiesta = c.a; cassettoScrivi(c.a, "", ""); mostra("vista-accesso"); return avvisa("Il link è scaduto o è già stato usato. Chiedine un altro."); }
      return mostra("vista-niente");
    }
    if (codice !== null) {
      if (!c || !c.v || !c.e || !FORMA_CODICE.test(codice)) {
        cassettoSvuota();
        mostra("vista-niente");
        return avvisa("Apri il link dallo stesso browser da cui hai chiesto di entrare. Torna su Claude e ricomincia.");
      }
      ritornoDalLink(codice, c);
      return;
    }
    mostra("vista-niente");
  }

  // Se qualcuno aggiunge un «#…» a pagina gia' aperta: si toglie subito, non si legge mai.
  window.addEventListener("hashchange", function () {
    if (!window.location.hash) { return; }
    try { window.history.replaceState(null, "", window.location.pathname + window.location.search); } catch (_) { /* niente */ }
  });

  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", parti); } else { parti(); }
})();
