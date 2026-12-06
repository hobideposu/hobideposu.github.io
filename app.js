/* Hobi Deposu – verileri Google E-Tablo'dan okuyup sayfayı doldurur. */
(function () {
  "use strict";

  var SHEETS = {
    Ayarlar: ["anahtar", "deger"],
    Yayinlar: ["saat"],
    Urunler: ["ad"],
    Galeri: ["foto"],
    SSS: ["soru", "cevap"]
  };
  var CACHE_KEY = "hobideposu-veri-v1";
  var cfg = window.HOBI_CONFIG || {};
  var state = { data: null, filter: "Tümü", query: "" };

  /* ---------- yardımcılar ---------- */
  function norm(s) {
    return String(s == null ? "" : s).trim().toLocaleLowerCase("tr")
      .replace(/ı/g, "i").normalize("NFD").replace(/[̀-ͯ]/g, "");
  }
  function yes(v) { return ["evet", "e", "var", "yes", "x", "1", "true", "dogru"].indexOf(norm(v)) > -1; }
  function no(v) { return ["hayir", "h", "yok", "no", "0", "false", "tukendi"].indexOf(norm(v)) > -1; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function $(id) { return document.getElementById(id); }

  function parseCSV(text) {
    var rows = [], row = [], cur = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cur); cur = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cur); rows.push(row); row = []; cur = "";
      } else cur += c;
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    if (!rows.length) return [];
    var head = rows[0].map(norm);
    return rows.slice(1).map(function (r) {
      var o = {};
      head.forEach(function (h, j) { if (h) o[h] = (r[j] || "").trim(); });
      return o;
    }).filter(function (o) {
      return Object.keys(o).some(function (k) { return o[k] !== ""; });
    });
  }

  function fetchSheet(name) {
    var url = "https://docs.google.com/spreadsheets/d/" + encodeURIComponent(cfg.SHEET_ID) +
      "/gviz/tq?tqx=out:csv&headers=1&sheet=" + encodeURIComponent(name) + "&_=" + Date.now();
    var ctrl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 10000);
    return fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).then(function (txt) {
      var rows = parseCSV(txt);
      var need = SHEETS[name];
      // Sekme yoksa Google ilk sekmeyi döndürebilir: beklenen sütun yoksa boş say.
      if (rows.length && !need.every(function (k) { return k in rows[0]; })) return [];
      return rows;
    });
  }

  function loadAll() {
    if (!cfg.SHEET_ID) return Promise.resolve(window.HOBI_ORNEK);
    var names = Object.keys(SHEETS);
    return Promise.all(names.map(function (n) {
      return fetchSheet(n).catch(function () { return null; });
    })).then(function (res) {
      if (res.every(function (r) { return r === null; })) throw new Error("Tabloya ulaşılamadı");
      var out = {};
      names.forEach(function (n, i) { out[n] = res[i] || []; });
      return out;
    });
  }

  /* ---------- ayarlar ve linkler ---------- */
  function settings(d) {
    var s = {};
    (d.Ayarlar || []).forEach(function (r) { s[norm(r.anahtar)] = r.deger || ""; });
    return s;
  }
  function igUser(v) {
    v = String(v || "").trim();
    var m = v.match(/instagram\.com\/([A-Za-z0-9._]+)/);
    if (m) v = m[1];
    v = v.replace(/^@/, "");
    return /^[A-Za-z0-9._]{1,30}$/.test(v) ? v : "";
  }
  function waNumber(v) {
    var n = String(v || "").replace(/\D/g, "");
    if (n.indexOf("0") === 0) n = "9" + n;          // 05xx -> 905xx
    if (n.length === 10) n = "90" + n;              // 5xx -> 905xx
    return n.length >= 11 ? n : "";
  }
  function waLink(num, msg) {
    return "https://wa.me/" + num + (msg ? "?text=" + encodeURIComponent(msg) : "");
  }

  function applySettings(s) {
    var ig = igUser(s.instagram);
    var wa = waNumber(s.whatsapp);
    state.ig = ig; state.wa = wa;
    document.querySelectorAll("[data-ig]").forEach(function (a) {
      a.href = ig ? "https://instagram.com/" + ig : "https://instagram.com/";
      a.target = "_blank"; a.rel = "noopener";
    });
    document.querySelectorAll("[data-wa]").forEach(function (a) {
      if (wa) { a.href = waLink(wa, "Merhaba Hobi Deposu!"); a.target = "_blank"; a.rel = "noopener"; a.hidden = false; }
      else a.hidden = true;
    });
    $("liveBar").hidden = !yes(s.canli_yayinda);
    var notice = $("notice");
    notice.textContent = s.duyuru || "";
    notice.hidden = !s.duyuru;
    if (s.odeme) $("payText").textContent = s.odeme;
    if (s.kargo) $("shipText").textContent = s.kargo;
    if (s.hakkimizda) $("aboutText").textContent = s.hakkimizda;
  }

  /* ---------- yayın takvimi ---------- */
  var DAYS = { pazar: 0, pazartesi: 1, sali: 2, carsamba: 3, persembe: 4, cuma: 5, cumartesi: 6 };
  var DAY_NAMES = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
  var MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

  function parseTime(v) {
    var m = String(v || "").match(/(\d{1,2})[:.](\d{2})/);
    return m ? { h: +m[1], m: +m[2] } : null;
  }
  function parseDate(v) {
    v = String(v || "").trim(); var m;
    if ((m = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/))) return new Date(+m[3], +m[2] - 1, +m[1]);
    if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], +m[2] - 1, +m[3]);
    return null;
  }
  function slots(rows) {
    var now = new Date(), GRACE = 60 * 60 * 1000, out = [];
    rows.forEach(function (r) {
      var t = parseTime(r.saat); if (!t) return;
      var when, once = false, d = parseDate(r.tarih);
      if (d) {
        once = true; when = d; when.setHours(t.h, t.m, 0, 0);
        if (when.getTime() + GRACE < now.getTime()) return;
      } else {
        var dow = DAYS[norm(r.gun)]; if (dow == null) return;
        when = new Date(now); when.setHours(t.h, t.m, 0, 0);
        when.setDate(when.getDate() + ((dow - now.getDay() + 7) % 7));
        if (when.getTime() + GRACE < now.getTime()) when.setDate(when.getDate() + 7);
      }
      out.push({ when: when, once: once, topic: r.konu || "", time: String(t.h).padStart(2, "0") + ":" + String(t.m).padStart(2, "0") });
    });
    return out.sort(function (a, b) { return a.when - b.when; });
  }
  function dayLabel(s) {
    var w = s.when, today = new Date(); today.setHours(0, 0, 0, 0);
    var diff = Math.round((new Date(w.getFullYear(), w.getMonth(), w.getDate()) - today) / 864e5);
    var name = DAY_NAMES[w.getDay()];
    if (diff === 0) return "Bugün · " + name;
    if (diff === 1) return "Yarın · " + name;
    return s.once ? w.getDate() + " " + MONTHS[w.getMonth()] + " · " + name : name;
  }
  function countdown(when) {
    var ms = when - new Date();
    if (ms <= 0) return "Şimdi yayındayız!";
    var min = Math.floor(ms / 6e4), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
    if (d) return d + " gün " + h + " saat sonra";
    if (h) return h + " saat " + m + " dk sonra";
    return m + " dk sonra";
  }
  function renderSchedule(rows) {
    var box = $("schedule"); box.textContent = "";
    var list = slots(rows);
    if (!list.length) {
      box.appendChild(el("p", "muted-light", "Yayın saatleri yakında burada! Instagram'dan takipte kal."));
      $("nextLive").hidden = true; return;
    }
    list.forEach(function (s, i) {
      var c = el("div", "slot" + (i === 0 ? " is-next" : ""));
      if (i === 0) c.appendChild(el("span", "slot-badge", "Sıradaki"));
      c.appendChild(el("span", "slot-day", dayLabel(s)));
      c.appendChild(el("span", "slot-time", s.time));
      if (s.topic) c.appendChild(el("span", "slot-topic", s.topic));
      box.appendChild(c);
    });
    var next = list[0];
    $("nextLive").hidden = false;
    $("nextWhen").textContent = dayLabel(next) + " " + next.time;
    var tick = function () { $("nextCountdown").textContent = countdown(next.when); };
    tick(); clearInterval(state.timer); state.timer = setInterval(tick, 30000);
  }

  /* ---------- ürünler ---------- */
  function photoUrl(v) {
    v = String(v || "").trim(); if (!v) return "";
    var m = v.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/);
    if (m) return "https://drive.google.com/thumbnail?id=" + m[1] + "&sz=w1000";
    if (/^https:\/\//i.test(v)) return v;
    if (!/[:\\]/.test(v) && !/^\/\//.test(v)) return v; // site klasöründeki dosya, ör. foto/zincir.jpg
    return "";
  }
  function priceText(v) {
    v = String(v || "").trim();
    if (!v) return "";
    return /^[\d.,\s]+$/.test(v) ? v + " ₺" : v;
  }
  var YARN = '<svg class="ph" viewBox="0 0 64 64" aria-hidden="true"><circle cx="30" cy="34" r="20"/><path d="M14 24c10 2 22 10 28 24M12 36c10-2 22 2 30 10M22 15c6 6 12 18 12 34M40 18c-6 4-12 14-14 34"/><path d="M48 46c6 2 8 6 6 10"/></svg>';

  function renderFilters(products) {
    var cats = ["Tümü"];
    products.forEach(function (p) { if (p.kategori && cats.indexOf(p.kategori) < 0) cats.push(p.kategori); });
    if (cats.indexOf(state.filter) < 0) state.filter = "Tümü";
    var box = $("filters"); box.textContent = "";
    box.hidden = cats.length < 3;
    cats.forEach(function (c) {
      var b = el("button", "chip", c);
      b.type = "button"; b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(c === state.filter));
      b.addEventListener("click", function () { state.filter = c; renderFilters(products); renderProducts(products); });
      box.appendChild(b);
    });
  }
  function renderProducts(products) {
    var box = $("products"); box.textContent = "";
    var q = norm(state.query);
    var list = products.filter(function (p) {
      if (state.filter !== "Tümü" && p.kategori !== state.filter) return false;
      return !q || norm([p.ad, p.aciklama, p.kategori].join(" ")).indexOf(q) > -1;
    });
    if (!list.length) {
      box.appendChild(el("p", "empty", products.length ? "Aradığın ürünü bulamadık. Bize yaz, hemen yardımcı olalım!" : "Ürünler yakında burada!"));
      return;
    }
    list.forEach(function (p) { box.appendChild(makeCard(p)); });
  }
  function makeCard(p) {
    {
      var out = no(p.stok);
      var card = el("article", "card" + (out ? " is-out" : ""));
      var img = el("div", "card-img");
      var src = photoUrl(p.foto);
      if (src) {
        var im = el("img"); im.src = src; im.alt = p.ad || ""; im.loading = "lazy";
        im.referrerPolicy = "no-referrer";
        im.onerror = function () { im.remove(); img.insertAdjacentHTML("afterbegin", YARN); };
        img.appendChild(im);
      } else img.innerHTML = YARN;
      var badges = el("div", "badges");
      if (yes(p.yeni)) badges.appendChild(el("span", "badge", "Yeni"));
      if (out) badges.appendChild(el("span", "badge out", "Tükendi"));
      img.appendChild(badges);
      card.appendChild(img);

      var body = el("div", "card-body");
      if (p.kategori) body.appendChild(el("span", "card-cat", p.kategori));
      body.appendChild(el("h3", null, p.ad || ""));
      if (p.aciklama) body.appendChild(el("p", null, p.aciklama));
      var foot = el("div", "card-foot");
      var pt = priceText(p.fiyat);
      if (pt) foot.appendChild(el("span", "price", pt));
      var ask = el("a", "ask" + (out ? "" : " order-btn"), out ? "Gelince haber ver →" : "Sipariş ver");
      var msg = "Merhaba! " + (p.ad || "") + (out ? " tekrar gelince haber verir misiniz?" : " sipariş etmek istiyorum.");
      ask.href = state.wa ? waLink(state.wa, msg) : (state.ig ? "https://ig.me/m/" + state.ig : "https://instagram.com/");
      ask.target = "_blank"; ask.rel = "noopener";
      foot.appendChild(ask);
      body.appendChild(foot);
      card.appendChild(body);
      return card;
    }
  }
  function renderNew(products) {
    var list = products.filter(function (p) { return yes(p.yeni) && !no(p.stok); }).slice(0, 4);
    var box = $("newProducts"); box.textContent = "";
    $("yeniler").hidden = !list.length;
    list.forEach(function (p) { box.appendChild(makeCard(p)); });
  }
  function money(v) {
    var n = String(v || "").replace(/[^\d]/g, "");
    return n ? Number(n).toLocaleString("tr-TR") + " TL" : "";
  }
  function applyShipping(s) {
    var raw = s.kargo_bedava_limit;
    var off = raw != null && no(raw);
    var amount = money(raw) || "1.500 TL";
    $("shipBanner").hidden = off;
    $("shipAmount").textContent = amount;
    $("shipAmount2").textContent = amount;
  }

  /* ---------- galeri & sss ---------- */
  function renderGallery(rows) {
    var box = $("gallery"); box.textContent = "";
    var items = rows.filter(function (r) { return photoUrl(r.foto); });
    $("galeri").hidden = !items.length;
    items.forEach(function (r) {
      var f = el("figure"), im = el("img");
      im.src = photoUrl(r.foto); im.alt = r.aciklama || "Müşteri çalışması"; im.loading = "lazy"; im.referrerPolicy = "no-referrer";
      f.appendChild(im);
      if (r.aciklama) f.appendChild(el("figcaption", null, r.aciklama));
      box.appendChild(f);
    });
  }
  function renderFaq(rows) {
    var box = $("faq"); box.textContent = "";
    rows.forEach(function (r) {
      if (!r.soru) return;
      var d = el("details");
      d.appendChild(el("summary", null, r.soru));
      d.appendChild(el("p", null, r.cevap || ""));
      box.appendChild(d);
    });
  }

  /* ---------- çalıştır ---------- */
  function render(d) {
    state.data = d;
    applySettings(settings(d));
    applyShipping(settings(d));
    renderSchedule(d.Yayinlar || []);
    renderFilters(d.Urunler || []);
    renderProducts(d.Urunler || []);
    renderGallery(d.Galeri || []);
    renderFaq(d.SSS || []);
    renderCats(d.Urunler || []);
    renderNew(d.Urunler || []);
    route(false);
  }

  /* ---------- sayfalar (ana sayfa, kategoriler, bölümler) ---------- */
  function slug(s) { return norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
  function categories(products) {
    var list = [];
    products.forEach(function (p) {
      if (!p.kategori) return;
      var f = list.filter(function (c) { return c.name === p.kategori; })[0];
      if (f) f.count++; else list.push({ name: p.kategori, count: 1 });
    });
    return list;
  }
  function tile(href, name, sub, photo, extra) {
    var a = el("a", "cat-tile" + (extra ? " " + extra : "")); a.href = href;
    var src = photoUrl(photo);
    if (src) { var im = el("img"); im.src = src; im.alt = ""; im.loading = "lazy"; im.referrerPolicy = "no-referrer"; a.appendChild(im); }
    else a.insertAdjacentHTML("afterbegin", YARN);
    var lab = el("span", "tile-label");
    lab.appendChild(el("strong", null, name));
    lab.appendChild(el("span", null, sub));
    a.appendChild(lab);
    return a;
  }
  function renderCats(products) {
    var cats = categories(products);
    var bar = $("catLinks"); bar.textContent = "";
    var cards = $("catCards"); cards.textContent = "";
    cats.forEach(function (c) {
      var href = "#kategori-" + slug(c.name);
      var a = el("a", "menu-link cat-link", c.name); a.href = href; a.dataset.cat = c.name;
      bar.appendChild(a);
      var withPhoto = products.filter(function (p) { return p.kategori === c.name && photoUrl(p.foto); })[0];
      cards.appendChild(tile(href, c.name, c.count + " ürün", withPhoto && withPhoto.foto));
    });
    cards.appendChild(tile("#urunler", "Tüm Ürünler", products.length + " ürün", "", "all"));
  }
  var VIEWS = ["siparis", "sss", "hakkimizda", "toptan"];
  function route(scroll) {
    var h = decodeURIComponent(location.hash.replace(/^#/, ""));
    var view = "home", cat = null;
    if (h === "urunler") { view = "urunler"; cat = "Tümü"; }
    else if (h.indexOf("kategori-") === 0) {
      var products = (state.data && state.data.Urunler) || [];
      var found = categories(products).filter(function (c) { return "kategori-" + slug(c.name) === h; })[0];
      if (found) { view = "urunler"; cat = found.name; }
    }
    else if (VIEWS.indexOf(h) > -1) view = h;
    document.querySelectorAll("[data-view]").forEach(function (s) {
      s.classList.toggle("view-off", s.dataset.view !== view);
    });
    if (view === "urunler" && state.data) {
      state.filter = cat;
      $("urunBaslik").textContent = cat === "Tümü" ? "Tüm ürünler" : cat;
      renderFilters(state.data.Urunler || []);
      renderProducts(state.data.Urunler || []);
    }
    document.querySelectorAll(".cat-link").forEach(function (a) {
      var on = view === "urunler" && (a.dataset.cat === "" ? cat === "Tümü" : a.dataset.cat === cat);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      if (a.dataset.nav === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    if (scroll) window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", function () { route(true); });
  document.querySelectorAll("[data-home]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      if (location.hash) history.pushState(null, "", location.pathname + location.search);
      route(true);
    });
  });
  window.addEventListener("popstate", function () { route(true); });


  /* ---------- takvim penceresi ---------- */
  var cal = $("takvim");
  function openCal() {
    if (!cal.open) { if (cal.showModal) cal.showModal(); else cal.setAttribute("open", ""); }
    document.body.classList.add("cal-open");
  }
  function closeCal() {
    if (cal.close) cal.close(); else cal.removeAttribute("open");
  }
  cal.addEventListener("close", function () {
    document.body.classList.remove("cal-open");
    if (location.hash === "#takvim") history.replaceState(null, "", location.pathname + location.search);
  });
  document.querySelectorAll("[data-open-cal]").forEach(function (b) {
    b.addEventListener("click", function (e) { e.preventDefault(); openCal(); });
  });
  cal.querySelector(".cal-close").addEventListener("click", closeCal);
  cal.addEventListener("click", function (e) { if (e.target === cal) closeCal(); });
  if (location.hash === "#takvim") openCal();

  /* ---------- toptan satış formu ---------- */
  (function () {
    var form = $("tradeForm"); if (!form) return;
    var err = $("tfError"), btn = $("tfSubmit");
    function digits(v) { return String(v || "").replace(/\D/g, ""); }
    function fail(msg, field) {
      err.textContent = msg; err.hidden = false;
      if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
    }
    form.addEventListener("input", function (e) { e.target.removeAttribute("aria-invalid"); err.hidden = true; });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      err.hidden = true;
      var v = {
        vergi: digits(form.vergi.value),
        adsoyad: form.adsoyad.value.trim(),
        dukkan: form.dukkan.value.trim(),
        adres: form.adres.value.trim(),
        telefon: form.telefon.value.trim()
      };
      if (v.vergi.length !== 10 && v.vergi.length !== 11) return fail("Vergi numarası 10 haneli (TC kimlik no ise 11 haneli) olmalı.", form.vergi);
      if (v.adsoyad.length < 3) return fail("Lütfen adını ve soyadını yaz.", form.adsoyad);
      if (v.dukkan.length < 2) return fail("Lütfen dükkânının adını yaz.", form.dukkan);
      if (v.adres.length < 8) return fail("Lütfen dükkânının adresini yaz.", form.adres);
      if (digits(v.telefon).length < 10) return fail("Lütfen geçerli bir telefon numarası yaz.", form.telefon);
      if (!$("tfKvkk").checked) return fail("Devam etmek için onay kutusunu işaretle.", $("tfKvkk"));
      var gf = cfg.TOPTAN_FORM || {};
      if (gf.url && gf.fields && gf.fields.vergi) {
        var body = new URLSearchParams();
        Object.keys(v).forEach(function (k) { if (gf.fields[k]) body.append(gf.fields[k], v[k]); });
        btn.disabled = true; btn.textContent = "Gönderiliyor…";
        fetch(gf.url, { method: "POST", mode: "no-cors", body: body }).then(function () {
          form.querySelectorAll(".field, .consent, #tfSubmit").forEach(function (n) { n.hidden = true; n.style.display = "none"; });
          $("tfDone").hidden = false;
        }).catch(function () {
          btn.disabled = false; btn.textContent = "Başvuruyu gönder";
          fail("Gönderilemedi, internet bağlantını kontrol edip tekrar dene ya da bize WhatsApp'tan yaz.");
        });
      } else if (state.wa) {
        var msg = "Merhaba, toptan satış başvurusu:\n" +
          "Vergi no: " + v.vergi + "\nAd soyad: " + v.adsoyad + "\nDükkân: " + v.dukkan +
          "\nAdres: " + v.adres + "\nTelefon: " + v.telefon;
        window.open(waLink(state.wa, msg), "_blank", "noopener");
        $("tfDone").hidden = false;
      } else {
        fail("Şu an başvuru alınamıyor, lütfen bize Instagram'dan yaz.");
      }
    });
  })();

  route(false);
  $("year").textContent = new Date().getFullYear();
  $("search").addEventListener("input", function (e) {
    state.query = e.target.value;
    if (state.query && $("urunler").classList.contains("view-off")) { location.hash = "urunler"; return; }
    if (state.data) renderProducts(state.data.Urunler || []);
  });

  var cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch (e) {}
  if (cached && cfg.SHEET_ID && cached.id === cfg.SHEET_ID) render(cached.data);

  loadAll().then(function (d) {
    render(d);
    if (cfg.SHEET_ID) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ id: cfg.SHEET_ID, data: d })); } catch (e) {} }
  }).catch(function () {
    if (!state.data) render(window.HOBI_ORNEK);
  });
})();
