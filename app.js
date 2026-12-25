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
  var CACHE_KEY = "hobideposu-veri-v2";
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
      // Ürünler ya da ayarlar eksikse site yanlış bilgi göstermesin; yeniden denenir
      if (res[names.indexOf("Urunler")] === null || res[names.indexOf("Ayarlar")] === null) throw new Error("Tabloya ulaşılamadı");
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
    if (m) return "https://drive.google.com/thumbnail?id=" + m[1] + "&sz=w1200";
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
  // Arama: her aranan kelime, üründeki bir kelimenin BAŞINA uymalı ("ip" → "ipler" evet, "klips" hayır)
  function fits(p, q) {
    var words = norm([p.ad, p.aciklama, p.kategori, (p.renkler || []).map(function (r) { return r[0]; }).join(" ")].join(" "))
      .split(/[^a-z0-9]+/).filter(Boolean);
    return norm(q).split(/[^a-z0-9]+/).filter(Boolean).every(function (w) {
      return words.some(function (h) { return h.indexOf(w) === 0; });
    });
  }
  function renderProducts(products) {
    var box = $("products"); box.textContent = "";
    var q = norm(state.query);
    var list = products.filter(function (p) {
      if (state.filter !== "Tümü" && p.kategori !== state.filter) return false;
      if (!q) return true;
      return fits(p, q);
    });
    if (!list.length) {
      box.appendChild(el("p", "empty", products.length ? "Aradığın ürünü bulamadık. Bize WhatsApp'tan yaz, hemen yardımcı olalım!" : "Ürünler yakında burada!"));
      return;
    }
    list.forEach(function (p) { box.appendChild(makeCard(p)); });
  }
  // Ürün fotoğrafına tıklayınca büyük göster
  // Büyüteç: fotoğrafın istenen yerini daha da yakınlaştırır (fare ile gezdirme, telefonda basılı tutup kaydırma)
  function setupLoupe(box) {
    var img = box.querySelector(".zoom-wrap img"), lens = box.querySelector(".loupe"), Z = 1.4;
    // Bilgisayar: fareyle gezdirilen hafif büyüteç (tekerlekle biraz artırılabilir)
    function show(e) {
      var r = img.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      if (x < 0 || y < 0 || x > r.width || y > r.height) { lens.classList.remove("on"); return; }
      var size = lens.offsetWidth || 180;
      lens.style.left = (x - size / 2) + "px"; lens.style.top = (y - size / 2) + "px";
      lens.style.backgroundSize = (r.width * Z) + "px " + (r.height * Z) + "px";
      lens.style.backgroundPosition = (size / 2 - x * Z) + "px " + (size / 2 - y * Z) + "px";
      lens.classList.add("on");
    }
    function hide() { lens.classList.remove("on"); }
    img.addEventListener("pointermove", function (e) { if (e.pointerType === "mouse") show(e); });
    img.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });
    img.addEventListener("wheel", function (e) {
      e.preventDefault();
      Z = Math.min(2, Math.max(1.2, Z + (e.deltaY < 0 ? 0.2 : -0.2)));
      show(e);
    }, { passive: false });

    // Telefon: iki parmakla yakınlaştırma, tek parmakla kaydırma, çift dokunuşla yakınlaş/geri dön
    var pts = {}, sc = 1, tx = 0, ty = 0, start = null, lastTap = 0;
    function apply(anim) {
      img.style.transition = anim ? "transform .2s" : "none";
      img.style.transform = sc === 1 ? "" : "translate(" + tx + "px," + ty + "px) scale(" + sc + ")";
    }
    function clamp() {
      var w = img.offsetWidth, h = img.offsetHeight;
      var mx = (w * (sc - 1)) / 2, my = (h * (sc - 1)) / 2;
      tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
    }
    function list() { return Object.keys(pts).map(function (k) { return pts[k]; }); }
    function snap() {
      var p = list(), r = img.getBoundingClientRect();
      if (p.length >= 2) {
        start = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), sc: sc, tx: tx, ty: ty,
          cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2,
          ox: r.left + r.width / 2 - tx, oy: r.top + r.height / 2 - ty };
      } else if (p.length === 1) start = { x: p[0].x, y: p[0].y, tx: tx, ty: ty };
      else start = null;
    }
    img.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse") return;
      try { img.setPointerCapture(e.pointerId); } catch (x) {}
      pts[e.pointerId] = { x: e.clientX, y: e.clientY }; snap();
    });
    img.addEventListener("pointermove", function (e) {
      if (e.pointerType === "mouse" || !pts[e.pointerId] || !start) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var p = list();
      if (p.length >= 2 && start.d) {
        var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        var ns = Math.max(1, Math.min(3, start.sc * d / start.d));
        var cx = (p[0].x + p[1].x) / 2, cy = (p[0].y + p[1].y) / 2;
        // parmakların ortasındaki nokta yerinde kalsın
        var k = ns / start.sc;
        tx = (start.cx - start.ox) - k * (start.cx - start.ox - start.tx) + (cx - start.cx);
        ty = (start.cy - start.oy) - k * (start.cy - start.oy - start.ty) + (cy - start.cy);
        sc = ns; clamp(); apply(false);
      } else if (p.length === 1 && sc > 1) {
        tx = start.tx + (p[0].x - start.x); ty = start.ty + (p[0].y - start.y); clamp(); apply(false);
      }
    });
    function up(e) {
      if (e.pointerType === "mouse") return;
      delete pts[e.pointerId];
      if (!list().length && e.type === "pointerup") {
        var now = Date.now();
        if (now - lastTap < 300) {
          if (sc > 1) { sc = 1; tx = ty = 0; }
          else { var r = img.getBoundingClientRect(); sc = 2.5;
            tx = (r.left + r.width / 2 - e.clientX) * 1.5; ty = (r.top + r.height / 2 - e.clientY) * 1.5; clamp(); }
          apply(true); lastTap = 0;
        } else lastTap = now;
      }
      if (sc < 1.05) { sc = 1; tx = ty = 0; apply(true); }
      snap();
    }
    img.addEventListener("pointerup", up);
    img.addEventListener("pointercancel", up);
    img.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    box.resetZoom = function () { pts = {}; sc = 1; tx = ty = 0; apply(false); hide(); };
  }
  // Büyük görünüm için yüksek çözünürlüklü kopya (foto/hd/), yoksa normal fotoğraf
  function hdSrc(src) {
    if (/drive\.google\.com\/thumbnail\?/.test(src)) return src.replace(/sz=w\d+/, "sz=w2400");
    return /\/foto\/(?!hd\/)[^/]+\.jpg/.test(src) ? src.replace("/foto/", "/foto/hd/") : src;
  }
  function openZoom(src, title) {
    var box = document.getElementById("zoomBox");
    if (!box) {
      box = el("div", "zoom-box"); box.id = "zoomBox";
      box.innerHTML = '<button class="zoom-close" aria-label="Kapat">×</button><figure><div class="zoom-wrap"><img alt=""><div class="loupe" aria-hidden="true"></div></div><figcaption></figcaption><p class="zoom-hint"></p></figure>';
      box.onclick = function (e) { if (e.target.tagName !== "IMG") closeZoom(); };
      setupLoupe(box);
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeZoom(); });
      document.body.appendChild(box);
    }
    var zi = box.querySelector(".zoom-wrap img"), hd = hdSrc(src);
    box.resetZoom();
    zi.onerror = function () { if (zi.src !== src) { zi.onerror = null; zi.src = src; box.querySelector(".loupe").style.backgroundImage = "url('" + src + "')"; } };
    zi.src = hd; zi.alt = title;
    box.querySelector("figcaption").textContent = title;
    box.querySelector(".loupe").style.backgroundImage = "url('" + hd + "')";
    box.querySelector(".zoom-hint").textContent = window.matchMedia("(hover: hover)").matches
      ? "🔍 Fareyi fotoğrafın üzerinde gezdirerek yakından bakın"
      : "🔍 İki parmağınızla yakınlaştırın, çift dokunarak yaklaşın";
    box.classList.add("open"); document.body.style.overflow = "hidden";
  }
  function closeZoom() {
    var box = document.getElementById("zoomBox");
    if (box && box.classList.contains("open")) { box.classList.remove("open"); document.body.style.overflow = ""; }
  }
  // Seçenekler renk ya da model olabilir (p.secenek === "Model"). Modellerde renk yuvarlağı gösterilmez.
  function isModel(p) { return p.secenek === "Model"; }
  function optWord(p) { return isModel(p) ? "model" : "renk"; }
  // Renk seçenekli ürünler: "Renk seç" düğmesi, açılan renk listesi, seçilen rengin fotoğrafı
  function colorPicker(p, card, onPick) {
    var wrap = el("div", "color-pick");
    var btn = el("button", "color-btn"); btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    var pickText = isModel(p) ? "Model seç" : "Renk seç";
    var dot = el("span", "sw sw-multi"), txt = el("span", "color-txt", pickText), cnt = el("span", "color-count", p.renkler.length + " " + optWord(p));
    btn.appendChild(dot); btn.appendChild(txt); btn.appendChild(cnt);
    btn.insertAdjacentHTML("beforeend", '<svg class="chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5"/></svg>');
    dot.style.background = "conic-gradient(" + p.renkler.map(function (r, i, a) {
      var c = /gradient/.test(r[1]) ? (r[1].match(/#[0-9a-f]{6}/gi) || ["#ccc"])[0] : r[1];
      return c + " " + (i / a.length * 360) + "deg " + ((i + 1) / a.length * 360) + "deg";
    }).join(",") + ")";
    var list = el("div", "color-list"); list.hidden = true; list.setAttribute("role", "listbox");
    var all = el("button", "color-opt is-on", null); all.type = "button";
    all.appendChild(el("span", "sw sw-multi")); all.firstChild.style.background = dot.style.background;
    dot.hidden = all.firstChild.hidden = isModel(p);
    all.appendChild(el("span", null, isModel(p) ? "Tüm modeller" : "Tüm renkler"));
    list.appendChild(all);
    function choose(r, b) {
      list.querySelectorAll(".color-opt").forEach(function (o) { o.classList.toggle("is-on", o === b); });
      txt.textContent = r ? r[0] : pickText;
      cnt.hidden = !!r;
      dot.className = "sw" + (r ? "" : " sw-multi");
      dot.style.background = r ? r[1] : all.firstChild.style.background;
      toggle(false); onPick(r);
    }
    all.onclick = function () { choose(null, all); };
    p.renkler.forEach(function (r) {
      var b = el("button", "color-opt"); b.type = "button"; b.setAttribute("role", "option");
      var sw = el("span", "sw"); sw.style.background = r[1]; sw.hidden = isModel(p);
      b.appendChild(sw); b.appendChild(el("span", null, r[0]));
      b.onclick = function () { choose(r, b); };
      list.appendChild(b);
      if (r[2]) { var pre = new Image(); pre.src = photoUrl(r[2]); }
    });
    function toggle(open) {
      list.hidden = !open; btn.setAttribute("aria-expanded", String(open)); card.classList.toggle("picking", open);
    }
    btn.onclick = function () { toggle(list.hidden); };
    document.addEventListener("click", function (e) { if (!list.hidden && !wrap.contains(e.target)) toggle(false); });
    wrap.addEventListener("keydown", function (e) { if (e.key === "Escape") { toggle(false); btn.focus(); } });
    wrap.appendChild(btn); wrap.appendChild(list);
    // (sonraki adımda açılır ki aynı tıklama listeyi hemen kapatmasın)
    wrap.open = function () { setTimeout(function () { toggle(true); btn.focus(); }, 0); };
    // fotoğraf kaydırılınca seçili rengi güncellemek için
    wrap.select = function (r) {
      var opts = list.querySelectorAll(".color-opt");
      choose(r, r ? opts[p.renkler.indexOf(r) + 1] : all);
    };
    return wrap;
  }
  // Kart fotoğrafını parmakla kaydırma / oklarla değiştirme
  function addSlider(img, im, slides, onSlide) {
    var cur = 0;
    var prev = el("button", "slide-arrow prev"), next = el("button", "slide-arrow next");
    prev.type = next.type = "button";
    prev.setAttribute("aria-label", "Önceki fotoğraf"); next.setAttribute("aria-label", "Sonraki fotoğraf");
    prev.innerHTML = '<svg viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2L2 8l6 6"/></svg>';
    next.innerHTML = '<svg viewBox="0 0 10 16" aria-hidden="true"><path d="M2 2l6 6-6 6"/></svg>';
    var dots = el("div", "slide-dots");
    slides.forEach(function (sl, i) {
      var d = el("button", "slide-dot"); d.type = "button"; d.setAttribute("aria-label", (i + 1) + ". fotoğraf");
      d.onclick = function (e) { e.stopPropagation(); go(i, true); };
      dots.appendChild(d);
    });
    function show(i) {
      cur = i;
      dots.querySelectorAll(".slide-dot").forEach(function (d, k) { d.classList.toggle("is-on", k === i); });
    }
    function go(i, fromUser) {
      i = (i + slides.length) % slides.length;
      show(i);
      im.classList.remove("slide-in"); void im.offsetWidth; im.classList.add("slide-in");
      if (fromUser) onSlide(slides[i], i);
    }
    prev.onclick = function (e) { e.stopPropagation(); go(cur - 1, true); };
    next.onclick = function (e) { e.stopPropagation(); go(cur + 1, true); };
    // Kaydırma: dokunmatik (touch) ve kalem/fare (pointer) için; yatay harekette sayfa kaymasın
    var sx = null, sy = 0, lx = 0, ly = 0, horiz = false, swiped = false;
    function startAt(x, y) { sx = lx = x; sy = ly = y; horiz = false; }
    function moveTo(x, y, e) {
      if (sx === null) return;
      lx = x; ly = y;
      var dx = x - sx, dy = y - sy;
      if (!horiz && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) horiz = true;
      if (horiz && e && e.cancelable) e.preventDefault();
    }
    function endAt() {
      if (sx === null) return;
      var dx = lx - sx, dy = ly - sy; sx = null;
      if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) {
        swiped = true; setTimeout(function () { swiped = false; }, 400);
        go(cur + (dx < 0 ? 1 : -1), true);
      }
    }
    img.addEventListener("touchstart", function (e) { startAt(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
    img.addEventListener("touchmove", function (e) { moveTo(e.touches[0].clientX, e.touches[0].clientY, e); }, { passive: false });
    img.addEventListener("touchend", endAt);
    img.addEventListener("touchcancel", endAt);
    if (!("ontouchstart" in window)) {
      img.addEventListener("pointerdown", function (e) { if (e.pointerType !== "mouse") startAt(e.clientX, e.clientY); });
      img.addEventListener("pointermove", function (e) { if (e.pointerType !== "mouse") moveTo(e.clientX, e.clientY, e); });
      img.addEventListener("pointerup", function (e) { if (e.pointerType !== "mouse") endAt(); });
    }
    im.addEventListener("click", function (e) { if (swiped) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    img.appendChild(prev); img.appendChild(next); img.appendChild(dots);
    img.classList.add("has-slides");
    show(0);
    return { set: function (i) { if (i > -1 && i !== cur) go(i, false); } };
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
        im.className = "zoomable"; im.title = "Büyütmek için dokun";
        im.onclick = function () { openZoom(im.src, im.alt || p.ad || ""); };
        img.appendChild(im);
        if (p.fotolar && p.fotolar.length > 1) {
          var views = el("div", "views");
          p.fotolar.forEach(function (f, i) {
            var t = el("button", "view-btn" + (i ? "" : " is-on")); t.type = "button";
            t.setAttribute("aria-label", (i + 1) + ". fotoğraf");
            t.style.backgroundImage = "url('" + photoUrl(f) + "')";
            t.onclick = function (e) {
              e.stopPropagation(); im.src = photoUrl(f);
              views.querySelectorAll(".view-btn").forEach(function (b) { b.classList.toggle("is-on", b === t); });
            };
            views.appendChild(t);
          });
          img.appendChild(views);
        }
      } else img.innerHTML = YARN;
      var badges = el("div", "badges");
      if (out) badges.appendChild(el("span", "badge out", "Tükendi"));
      img.appendChild(badges);
      card.appendChild(img);

      var body = el("div", "card-body");
      if (p.kategori) body.appendChild(el("span", "card-cat", p.kategori));
      body.appendChild(el("h3", null, p.ad || ""));
      if (p.aciklama) body.appendChild(el("p", null, p.aciklama));
      var picked = null, ask, picker = null;
      if (p.renkler && p.renkler.length === 1) {
        picked = p.renkler[0];
        var one = el("div", "color-one"), sw1 = el("span", "sw"); sw1.style.background = picked[1]; sw1.hidden = isModel(p);
        one.appendChild(sw1); one.appendChild(el("span", null, (isModel(p) ? "Model: " : "Renk: ") + picked[0]));
        body.appendChild(one);
      } else if (p.renkler && p.renkler.length) {
        var slider = null;
        picker = colorPicker(p, card, function (r) {
          picked = r;
          var im2 = img.querySelector("img");
          if (im2 && (!r || r[2])) im2.src = photoUrl(r ? r[2] : p.foto);
          if (im2) { im2.alt = (p.ad || "") + (r ? " – " + r[0] : ""); }
          if (slider) slider.set(r ? slides.indexOf(r) : 0);
          setOrder();
        });
        body.appendChild(picker);
        var slides = [null].concat(p.renkler.filter(function (r) { return r[2]; }));
        var im3 = img.querySelector("img");
        if (im3 && slides.length > 1) slider = addSlider(img, im3, slides, function (r) { picker.select(r); });
      }
      var foot = el("div", "card-foot");
      var pt = priceText(p.fiyat);
      if (pt) foot.appendChild(el("span", "price", pt));
      function setOrder() {
        if (!out) return;
        var name = (p.ad || "") + (picked ? " (" + picked[0] + ")" : "");
        var msg = "Merhaba! " + name + " tekrar gelince haber verir misiniz?";
        ask.href = state.wa ? waLink(state.wa, msg) : (state.ig ? "https://ig.me/m/" + state.ig : "https://instagram.com/");
      }
      if (out) {
        ask = el("a", "ask", "Gelince haber ver →");
        ask.target = "_blank"; ask.rel = "noopener";
        setOrder();
      } else {
        // Sepete ekle: renkli üründe önce renk seçilmeli
        ask = el("button", "ask order-btn add-btn");
        ask.type = "button";
        ask.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg><span>Sepete ekle</span>';
        ask.onclick = function () {
          if (p.renkler && p.renkler.length > 1 && !picked) {
            if (picker) picker.open();
            toast(isModel(p) ? "Önce modelini seç, sonra sepete ekle 🙂" : "Önce rengini seç, sonra sepete ekle 🙂");
            return;
          }
          cartAdd(p, picked);
          ask.classList.remove("added"); void ask.offsetWidth; ask.classList.add("added");
        };
      }
      foot.appendChild(ask);
      body.appendChild(foot);
      card.appendChild(body);
      return card;
    }
  }
  function renderNew(products) {
    var list = products.filter(function (p) { return yes(p.yeni) && !no(p.stok); }).slice(0, 4);
    var box = $("newProducts"); box.textContent = "";
    $("yeniler").hidden = !cfg.YENI_GELENLER || !list.length;
    list.forEach(function (p) { box.appendChild(makeCard(p)); });
  }
  // Dikey ya da kare fotoğrafta ürün, etrafındaki beyaz boşluk yüzünden küçücük kalmasın:
  // ürünün fotoğraftaki yerini bulup vitrini dolduracak kadar büyütür.
  // Yer bulunamazsa (ör. arka plan beyaz değilse) fotoğraf bütün hâliyle kalır.
  function fitPhoto(im, v) {
    var m = String(v || "").match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/);
    var probe = new Image();
    probe.crossOrigin = "anonymous"; probe.referrerPolicy = "no-referrer";
    probe.onload = function () {
      var w = probe.naturalWidth, h = probe.naturalHeight;
      if (!w || !h || w / h > 1.3) return; // 4:3 fotoğraflar vitrine zaten tam oturur
      var k = 200 / Math.max(w, h), cw = Math.round(w * k), ch = Math.round(h * k), px;
      try {
        var c = document.createElement("canvas"); c.width = cw; c.height = ch;
        var g = c.getContext("2d"); g.drawImage(probe, 0, 0, cw, ch);
        px = g.getImageData(0, 0, cw, ch).data;
      } catch (e) { return; }
      var x0 = cw, y0 = ch, x1 = -1, y1 = -1, edge = 0;
      for (var y = 0; y < ch; y++) for (var x = 0; x < cw; x++) {
        var o = (y * cw + x) * 4;
        if (Math.min(px[o], px[o + 1], px[o + 2]) > 238) continue;
        if (!x || !y || x === cw - 1 || y === ch - 1) edge++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0 || edge > (cw + ch) * 0.2) return; // boş ya da arka planı beyaz olmayan fotoğraf
      var bw = x1 - x0 + 1, bh = y1 - y0 + 1;
      var s = Math.min(3.44 / bw, 2.58 / bh); // vitrin 4x3 birim, kenarlarda %7 boşluk
      im.style.cssText = "position:absolute;max-width:none;width:" + (s * cw / 4 * 100) + "%;height:" + (s * ch / 3 * 100) +
        "%;left:" + (50 - s * (x0 + bw / 2) / 4 * 100) + "%;top:" + (50 - s * (y0 + bh / 2) / 3 * 100) + "%";
    };
    probe.src = m ? "https://lh3.googleusercontent.com/d/" + m[1] + "=w400" : photoUrl(v);
  }
  // Ana sayfa: büyük ürün vitrini (parmakla ya da noktalarla kaydırılır)
  function renderHome(products) {
    var list = products.filter(function (p) { return !no(p.stok); });
    // Panelde "Ana ekranda kaysın" açılan ürünler; hiçbiri açılmadıysa ilk 6 ürün
    var chosen = list.filter(function (p) { return p.vitrin; });
    var show = chosen.length ? chosen.slice(0, 10) : list.slice(0, 6), dots = $("showDots"), track = $("showTrack"), i = 0;
    $("showcase").hidden = !show.length;
    dots.textContent = ""; track.textContent = "";
    clearInterval(state.showTimer);
    if (!show.length) return;
    show.forEach(function (p, j) {
      var a = el("a", "show-main"); a.href = "#urunler";
      var im = el("img"); im.src = photoUrl(p.foto); im.alt = p.ad || ""; im.draggable = false;
      if (j) im.loading = "lazy";
      fitPhoto(im, p.foto);
      a.setAttribute("aria-label", p.ad || "");
      a.appendChild(im);
      a.onclick = function (e) { e.preventDefault(); searchBox.value = p.ad || ""; showResults(p.ad || ""); };
      track.appendChild(a);
      var b = el("button", "show-dot"); b.type = "button"; b.setAttribute("aria-label", p.ad || (j + 1) + ". ürün");
      b.onclick = function () { go(j); restart(); };
      dots.appendChild(b);
    });
    function mark() {
      dots.querySelectorAll("button").forEach(function (b, j) { b.setAttribute("aria-current", String(j === i)); });
    }
    function go(n) {
      i = (n + show.length) % show.length;
      track.scrollTo({ left: i * track.clientWidth, behavior: "smooth" });
      mark();
    }
    var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    function restart() { clearInterval(state.showTimer); if (!calm) state.showTimer = setInterval(function () { go(i + 1); }, 4500); }
    var t;
    track.onscroll = function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var n = Math.round(track.scrollLeft / track.clientWidth);
        if (n !== i) { i = n; mark(); restart(); }
      }, 80);
    };
    // Parmak vitrindeyken otomatik geçiş beklesin
    track.ontouchstart = function () { clearInterval(state.showTimer); };
    track.ontouchend = restart;
    track.scrollLeft = 0; mark(); restart();
  }
  function money(v) {
    var n = String(v || "").replace(/[^\d]/g, "");
    return n ? Number(n).toLocaleString("tr-TR") + " TL" : "";
  }
  function applyShipping(s) {
    var raw = s.kargo_bedava_limit;
    var off = raw != null && no(raw);
    var amount = money(raw) || "1.500 TL";
    state.shipLimit = off ? 0 : (Number(String(raw || "").replace(/[^\d]/g, "")) || 1500);
    $("shipBanner").hidden = off;
    document.querySelectorAll(".ship-amt").forEach(function (n) { n.textContent = amount; });
    document.querySelectorAll("[data-ship-note]").forEach(function (n) { n.hidden = off; });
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
  // Sitede tablodan bağımsız gösterilen ürünler (Fatma'nın gönderdiği gerçek fotoğraflar).
  // Tabloda aynı adda ürün varsa ve "foto" boşsa, sadece fotoğraf ona eklenir.
  var EK_URUNLER = [
    { ad: "5 cm Cüzdan Klips", kategori: "Çanta Malzemeleri", foto: "foto/klips-hepsi.jpg", renkler: [
      ["Açık Mavi", "#4FC3E8", "foto/klips-acik-mavi.jpg"],
      ["İnci", "#F4EEDF", "foto/klips-inci.jpg"],
      ["Kahverengi", "#5A2E1A", "foto/klips-kahverengi.jpg"],
      ["Kırmızı", "#D7263D", "foto/klips-kirmizi.jpg"],
      ["Koyu Mavi", "#1F4FB8", "foto/klips-koyu-mavi.jpg"],
      ["Mor", "#6A2DBF", "foto/klips-mor.jpg"],
      ["Pembe", "#E8336B", "foto/klips-pembe.jpg"],
      ["Pudra", "#F6B9A8", "foto/klips-pudra.jpg"],
      ["Sarı", "#E9A21F", "foto/klips-sari.jpg"],
      ["Siyah", "#151515", "foto/klips-siyah.jpg"] ] },
    { ad: "13 cm Yuvarlak Metal Sap", kategori: "Çanta Malzemeleri", foto: "foto/metal-sap-hepsi.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/metal-sap-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/metal-sap-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/metal-sap-gumus.jpg"] ] },
    { ad: "L Cüzdan Klips", kategori: "Çanta Malzemeleri", foto: "foto/l-klips-gold.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/l-klips-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/l-klips-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/l-klips-gumus.jpg"] ] },
    { ad: "Küp Çanta Zinciri", diger: ["Küp Zincir"], kategori: "Çanta Malzemeleri", foto: "foto/kup-zincir-hepsi.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/kup-zincir-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/kup-zincir-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/kup-zincir-gumus.jpg"] ] },
    { ad: "Yuvarlak Kilit", kategori: "Çanta Malzemeleri", foto: "foto/yuvarlak-kilit-hepsi.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/yuvarlak-kilit-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/yuvarlak-kilit-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/yuvarlak-kilit-gumus.jpg"] ] },
    { ad: "Üçgen Kilit", kategori: "Çanta Malzemeleri", foto: "foto/ucgen-kilit-hepsi.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/ucgen-kilit-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/ucgen-kilit-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/ucgen-kilit-gumus.jpg"] ] },
    { ad: "Deri Dikmeli Spor Sap", kategori: "Çanta Malzemeleri", foto: "foto/deri-spor-sap.jpg", renkler: [
      ["Krem", "#EFE2C8"], ["Gri", "#6E6A66"], ["Bej", "#E3C9A3"], ["Siyah", "#151515"],
      ["Kahverengi", "#5A2A1C"], ["Haki", "#5E6340"], ["Taba", "#C1652A"], ["Bordo", "#5E1F1C"] ] },
    { ad: "Dikmeli Mıknatıslı Çıtçıt", kategori: "Çanta Malzemeleri", foto: "foto/citcit-hepsi.jpg", renkler: [
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)"], ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)"], ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)"] ] },
    { ad: "Çanta Zinciri", diger: ["Klasik Çanta Zinciri"], kategori: "Çanta Malzemeleri", foto: "foto/canta-zinciri-hepsi.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/canta-zinciri-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/canta-zinciri-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/canta-zinciri-gumus.jpg"] ] },
    { ad: "D Demir Sap", diger: ["D Model Metal Çanta Sapı"], kategori: "Çanta Malzemeleri", foto: "foto/d-demir-sap-gold.jpg", renkler: [
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/d-demir-sap-gold.jpg"] ] },
    { ad: "Yay Halka", kategori: "Hobi Malzemeleri", foto: "foto/yay-halka-hepsi.jpg", renkler: [
      ["Antrasit", "linear-gradient(135deg,#7A7D83,#35373B)", "foto/yay-halka-antrasit.jpg"],
      ["Gold", "linear-gradient(135deg,#F1D9A6,#B8925A)", "foto/yay-halka-gold.jpg"],
      ["Gümüş", "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "foto/yay-halka-gumus.jpg"] ] },
    { ad: "Tığ Seti", kategori: "Hobi Malzemeleri", foto: "foto/tig-seti-1.jpg", fotolar: ["foto/tig-seti-1.jpg", "foto/tig-seti-2.jpg"] },
    { ad: "Akrilik Sap", goster: "Akrilik Çanta Sapı", kategori: "Çanta Malzemeleri", foto: "foto/akrilik-sap-hepsi.jpg", renkler: [
      ["Kehribar", "linear-gradient(135deg,#F0A040,#8E2A12 60%,#3A0E06)", "foto/akrilik-sap-kehribar.jpg"],
      ["Siyah Beyaz", "linear-gradient(135deg,#F2F3F5 50%,#151515 50%)", "foto/akrilik-sap-siyah-beyaz.jpg"] ] },
    { ad: "Bambu Görünümlü Akrilik Çanta Sapı", goster: "Akrilik Çanta Sapı", kategori: "Çanta Malzemeleri", foto: "foto/bambu-sap-hepsi.jpg", renkler: [
      ["Kaplumbağa Desen", "linear-gradient(135deg,#C9822B,#5B220C 60%,#2E1208)", "foto/bambu-sap-kaplumbaga.jpg"],
      ["Krem", "#EFE6D2", "foto/bambu-sap-krem.jpg"],
      ["Hardal", "#D9A21B", "foto/bambu-sap-hardal.jpg"] ] },
    { ad: "Bambu Görünümlü Çanta Sapı – İnce Halka", kategori: "Çanta Malzemeleri", foto: "foto/bambu-sap-ince-halka.jpg" },
    { ad: "Bambu Görünümlü Çanta Sapı – Örgü Model", kategori: "Çanta Malzemeleri", foto: "foto/bambu-sap-orgu.jpg" }
  ];
  // Tablodan renkli ürün: aynı "ad" ile birden çok satır, her satırın "renk" sütunu dolu.
  // "renk" boş satır = ürünün ana satırı (toplu fotoğraf, fiyat, açıklama).
  // "renk" sütununda "Model: İstiridye" yazıyorsa seçenek renk değil modeldir.
  // "renk" dolu satır = o rengin seçeneği (kendi fotoğrafı varsa renk seçilince o görünür).
  var RENK_KODLARI = {
    "gold": "linear-gradient(135deg,#F1D9A6,#B8925A)", "altin": "linear-gradient(135deg,#F1D9A6,#B8925A)",
    "gumus": "linear-gradient(135deg,#F2F3F5,#A9ADB3)", "antrasit": "linear-gradient(135deg,#7A7D83,#35373B)",
    "bronz": "linear-gradient(135deg,#D9A066,#7A4A22)", "rose": "linear-gradient(135deg,#F3C6B8,#B7746A)",
    "siyah": "#151515", "beyaz": "#FFFFFF", "krem": "#EFE6D2", "ekru": "#EFE6D2", "bej": "#E3C9A3",
    "gri": "#8A8682", "fume": "#5B5A58", "kahverengi": "#5A2E1A", "kahve": "#5A2E1A", "taba": "#C1652A",
    "camel": "#C19A6B", "vizon": "#A8927E", "kirmizi": "#D7263D", "bordo": "#5E1F1C", "pembe": "#E8336B",
    "pudra": "#F6B9A8", "fusya": "#D1258A", "mor": "#6A2DBF", "lila": "#B79AD8", "leylak": "#B79AD8",
    "mavi": "#2F6FD6", "acik mavi": "#4FC3E8", "bebe mavisi": "#A8D8F0", "koyu mavi": "#1F4FB8",
    "lacivert": "#1B2A5A", "turkuaz": "#1FB5B0", "yesil": "#2E9B4F", "acik yesil": "#8ED081",
    "koyu yesil": "#1F5B33", "mint": "#A8E6CF", "haki": "#5E6340", "zeytin": "#6B6B2A", "sari": "#E9C21F",
    "hardal": "#D9A21B", "turuncu": "#F07B1F", "somon": "#F59A80", "mercan": "#F26B5B",
    "kaplumbaga desen": "linear-gradient(135deg,#C9822B,#5B220C 60%,#2E1208)", "siyah beyaz": "linear-gradient(135deg,#F2F3F5 50%,#151515 50%)",
    "inci": "#F4EEDF", "seffaf": "linear-gradient(135deg,#FFFFFF,#DDE6EA)", "kehribar": "linear-gradient(135deg,#F0A040,#8E2A12 60%,#3A0E06)"
  };
  function renkKodu(ad) {
    var n = norm(ad);
    if (RENK_KODLARI[n]) return RENK_KODLARI[n];
    // "Açık Pembe", "Gold Kaplama" gibi: içindeki bilinen renk adını kullan
    var keys = Object.keys(RENK_KODLARI).sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < keys.length; i++) if ((" " + n + " ").indexOf(" " + keys[i] + " ") > -1) return RENK_KODLARI[keys[i]];
    return "conic-gradient(#E8336B,#E9C21F,#2E9B4F,#2F6FD6,#6A2DBF,#E8336B)";
  }
  // Panel bu işareti "fotolar" sütununa ekler: ürün ana ekranda kayan resimlerde görünsün
  var VITRIN_ISARETI = "foto/ana-ekran";
  function tablodanRenkler(d) {
    var rows = d.Urunler || [];
    var colored = {}, ids = {};
    // Panelden gelen satırlarda "id" vardır: aynı adlı iki ayrı ürün birbirine karışmaz.
    rows.forEach(function (r) { var n = norm(r.ad); if (n && r.id && !ids[n]) ids[n] = r.id; });
    function rowKey(r) { return "#" + (r.id || ids[norm(r.ad)] || norm(r.ad)); }
    rows.forEach(function (r) {
      if (typeof r.fotolar === "string") {
        var f = r.fotolar.split(/\s+/).filter(Boolean); // ek fotoğraflar, boşlukla ayrılır
        r.fotolar = f.filter(function (x) { return x !== VITRIN_ISARETI; });
        r.vitrin = r.fotolar.length < f.length;
      }
      if (String(r.renk || "").trim() && String(r.ad || "").trim()) colored[rowKey(r)] = true;
    });
    if (!Object.keys(colored).length) return;
    var out = [], groups = {};
    rows.forEach(function (r) {
      var key = rowKey(r);
      if (!colored[key]) { out.push(r); return; }
      var g = groups[key];
      if (!g) {
        g = groups[key] = Object.assign({}, r, { renkler: [] });
        g.foto = ""; g.fiyat = ""; g.aciklama = ""; g.stok = "";
        delete g.renk; out.push(g);
      }
      var renk = String(r.renk || "").trim();
      ["kategori", "fiyat", "aciklama"].forEach(function (k) {
        // ana satırdaki bilgi önce gelir; yoksa ilk dolu renk satırınınki
        if (String(r[k] || "").trim() && (!renk || !String(g[k] || "").trim())) g[k] = r[k];
      });
      if (!renk) {
        if (String(r.foto || "").trim()) g.foto = r.foto;
        g.stok = r.stok; g.fotolar = r.fotolar; g.vitrin = r.vitrin;
        return;
      }
      if (no(r.stok)) return; // stokta olmayan renk listede görünmez
      var model = renk.match(/^model\s*:\s*(.+)$/i);
      if (model) { g.secenek = "Model"; renk = model[1]; }
      var c = [renk, renkKodu(renk)];
      if (String(r.foto || "").trim()) c.push(r.foto);
      g.renkler.push(c);
    });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      if (!String(g.foto || "").trim()) {
        var first = g.renkler.filter(function (c) { return c[2]; })[0];
        if (first) g.foto = first[2];
      }
      if (!String(g.stok || "").trim()) g.stok = g.renkler.length ? "evet" : "hayır";
      if (!g.renkler.length) delete g.renkler;
    });
    d.Urunler = out;
  }
  function ekUrunler(d) {
    // Yönetim paneli kurulunca bütün ürünler tablodadır; buradaki liste artık kullanılmaz.
    if (yes(settings(d).panel)) return;
    var list = d.Urunler = d.Urunler || [];
    var sheet = list.slice(), used = [], shared = [];
    EK_URUNLER.forEach(function (e) {
      // ad = tablodaki adı (eşleştirme için), goster = sitede görünen ad (varsa)
      var names = [e.ad].concat(e.diger || []).map(norm);
      var f = sheet.filter(function (p) { return used.indexOf(p) < 0 && names.indexOf(norm(p.ad)) > -1; })[0];
      if (!f) {
        var n = Object.assign({ aciklama: "", fiyat: "", stok: "evet", yeni: "evet" }, e);
        if (e.goster) {
          n.ad = e.goster;
          // Tabloda sitedeki adıyla yazılmış satır varsa (aynı adlı ürünler ortak kullanır) fiyatını al
          var g = sheet.filter(function (p) { return norm(p.ad) === norm(e.goster); })[0];
          if (g) {
            ["fiyat", "aciklama", "stok"].forEach(function (k) { if (String(g[k] || "").trim()) n[k] = g[k]; });
            if (shared.indexOf(g) < 0) shared.push(g);
          }
        }
        delete n.diger; delete n.goster; list.push(n);
      } else {
        used.push(f);
        if (e.goster) f.ad = e.goster;
        if (!String(f.foto || "").trim()) f.foto = e.foto;
        if (e.renkler && !f.renkler) f.renkler = e.renkler;
        if (e.fotolar && !f.fotolar) f.fotolar = e.fotolar;
      }
    });
    // ortak kullanılan satırın kendisi ayrıca listelenmesin
    shared.forEach(function (g) { var i = list.indexOf(g); if (i > -1 && used.indexOf(g) < 0) list.splice(i, 1); });
  }
  /* ---------- sepet (WhatsApp'tan sipariş) ---------- */
  var CART_KEY = "hobideposu-sepet-v1";
  var cart = [];
  try { cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]") || []; } catch (e) { cart = []; }
  if (!Array.isArray(cart)) cart = [];
  function saveCart() { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) {} }
  // "120", "120,50", "1.250", "1.250,00 TL" -> sayı; fiyat yoksa null
  function priceNum(v) {
    var t = String(v == null ? "" : v).replace(/[^\d.,]/g, "");
    if (!/\d/.test(t)) return null;
    if (t.indexOf(",") > -1) t = t.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    var n = parseFloat(t);
    return isFinite(n) && n > 0 ? n : null;
  }
  function tl(n) {
    return n.toLocaleString("tr-TR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " TL";
  }
  // Sepetteki ürünün güncel bilgisi (fiyat tabloda değişirse sepete de yansır)
  function liveItem(it) {
    var list = (state.data && state.data.Urunler) || [];
    var p = list.filter(function (x) { return x.ad === it.ad; })[0];
    var color = p && p.renkler && it.renk ? p.renkler.filter(function (r) { return r[0] === it.renk; })[0] : null;
    return {
      fiyat: priceNum(p ? p.fiyat : it.fiyat),
      foto: photoUrl((color && color[2]) || (p && p.foto) || it.foto),
      out: p ? no(p.stok) : false
    };
  }
  function cartAdd(p, picked) {
    var renk = picked ? picked[0] : "";
    var f = cart.filter(function (x) { return x.ad === p.ad && x.renk === renk; })[0];
    if (f) f.adet = Math.min(999, f.adet + 1);
    else cart.push({ ad: p.ad || "", renk: renk, secenek: isModel(p) ? "Model" : "", adet: 1, fiyat: p.fiyat || "", foto: (picked && picked[2]) || p.foto || "" });
    saveCart(); renderCart();
    var c = $("cartCount"); c.classList.remove("pop"); void c.offsetWidth; c.classList.add("pop");
    toast((p.ad || "Ürün") + (renk ? " (" + renk + ")" : "") + " sepete eklendi", true);
  }
  function cartSums() {
    var total = 0, missing = 0, count = 0;
    cart.forEach(function (it) {
      var n = liveItem(it).fiyat; count += it.adet;
      if (n == null) missing++; else total += n * it.adet;
    });
    return { total: total, missing: missing, count: count };
  }
  function cartMessage() {
    var s = cartSums(), lines = ["Merhaba Hobi Deposu! Siteden sipariş vermek istiyorum:", ""];
    cart.forEach(function (it, i) {
      var n = liveItem(it).fiyat;
      lines.push((i + 1) + ") " + it.ad + (it.renk ? " (" + (isModel(it) ? "Model: " : "") + it.renk + ")" : "") + " x " + it.adet +
        (n == null ? " = fiyatını öğrenmek istiyorum" : " = " + tl(n * it.adet)));
    });
    lines.push("");
    if (s.total) lines.push("Toplam: " + tl(s.total) + (s.missing ? " (+ fiyatı sorulacak ürünler)" : ""));
    else lines.push("Toplam tutarı öğrenebilir miyim?");
    if (state.shipLimit && s.total >= state.shipLimit) lines.push("Kargo: bedava 🎉");
    return lines.join("\n");
  }
  function qtyBtn(label, aria, fn) {
    var b = el("button", "qty-btn", label); b.type = "button"; b.setAttribute("aria-label", aria);
    b.onclick = fn; return b;
  }
  function renderCart() {
    var s = cartSums();
    var cnt = $("cartCount");
    cnt.textContent = s.count > 99 ? "99+" : String(s.count);
    cnt.hidden = !s.count;
    $("cartBtn").setAttribute("aria-label", "Sepetim, " + s.count + " ürün");
    var list = $("cartList"); list.textContent = "";
    $("cartFoot").hidden = !cart.length;
    if (!cart.length) {
      var empty = el("div", "cart-empty");
      empty.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>');
      empty.appendChild(el("p", null, "Sepetin şu an boş."));
      var go = el("a", "btn btn-outline", "Ürünlere göz at"); go.href = "#urunler";
      go.onclick = function () { closeCart(); };
      empty.appendChild(go);
      list.appendChild(empty);
      return;
    }
    cart.forEach(function (it, i) {
      var live = liveItem(it);
      var row = el("div", "cart-item");
      if (live.foto) { var im = el("img"); im.src = live.foto; im.alt = ""; im.referrerPolicy = "no-referrer"; row.appendChild(im); }
      else row.appendChild(el("span", "cart-ph"));
      var info = el("div", "cart-info");
      info.appendChild(el("strong", null, it.ad));
      if (it.renk) info.appendChild(el("small", null, (isModel(it) ? "Model: " : "Renk: ") + it.renk));
      info.appendChild(el("span", "cart-unit", live.fiyat == null ? "Fiyatı sorulacak" : tl(live.fiyat) + " / adet"));
      var qty = el("div", "qty");
      qty.appendChild(qtyBtn("−", "Bir azalt", function () {
        if (it.adet > 1) it.adet--; else cart.splice(i, 1);
        saveCart(); renderCart();
      }));
      qty.appendChild(el("span", "qty-num", String(it.adet)));
      qty.appendChild(qtyBtn("+", "Bir artır", function () { it.adet = Math.min(999, it.adet + 1); saveCart(); renderCart(); }));
      info.appendChild(qty);
      row.appendChild(info);
      var side = el("div", "cart-side");
      side.appendChild(el("span", "cart-line", live.fiyat == null ? "—" : tl(live.fiyat * it.adet)));
      var del = el("button", "cart-del", "Sil"); del.type = "button";
      del.setAttribute("aria-label", it.ad + " sepetten çıkar");
      del.onclick = function () { cart.splice(i, 1); saveCart(); renderCart(); };
      side.appendChild(del);
      row.appendChild(side);
      list.appendChild(row);
    });
    $("cartTotal").textContent = s.total ? tl(s.total) : (s.missing ? "Sorulacak" : "0 TL");
    var note = $("cartNote");
    note.hidden = !s.missing;
    note.textContent = s.missing ? "Fiyatı henüz yazılmamış ürünlerin tutarını WhatsApp'ta size bildireceğiz." : "";
    var ship = $("cartShip");
    if (state.shipLimit) {
      ship.hidden = false;
      var left = state.shipLimit - s.total;
      ship.textContent = left <= 0 ? "🎉 Kargonuz bedava!" : "🚚 " + tl(left) + " daha ekleyin, kargo bedava olsun!";
      ship.classList.toggle("ok", left <= 0);
    } else ship.hidden = true;
    var send = $("cartSend"), msg = cartMessage();
    if (state.wa) { send.href = waLink(state.wa, msg); send.onclick = null; }
    else {
      // WhatsApp numarası henüz yoksa: mesajı kopyala, Instagram'dan yazsın
      send.href = state.ig ? "https://ig.me/m/" + state.ig : "https://instagram.com/";
      send.onclick = function () {
        if (navigator.clipboard) navigator.clipboard.writeText(msg).catch(function () {});
        toast("Siparişin kopyalandı, Instagram mesajına yapıştırıp gönder");
      };
    }
  }
  var cartBox = $("cartBox");
  function openCart() {
    renderCart();
    if (!cartBox.open) { if (cartBox.showModal) cartBox.showModal(); else cartBox.setAttribute("open", ""); }
    document.body.classList.add("cal-open");
  }
  function closeCart() { if (cartBox.close) cartBox.close(); else cartBox.removeAttribute("open"); }
  cartBox.addEventListener("close", function () { document.body.classList.remove("cal-open"); });
  cartBox.addEventListener("click", function (e) { if (e.target === cartBox) closeCart(); });
  cartBox.querySelector(".cart-close").addEventListener("click", closeCart);
  $("cartBtn").addEventListener("click", openCart);
  $("cartClear").addEventListener("click", function () { cart = []; saveCart(); renderCart(); });
  // Başka sekmede sepet değişirse güncelle
  window.addEventListener("storage", function (e) {
    if (e.key !== CART_KEY) return;
    try { cart = JSON.parse(e.newValue || "[]") || []; } catch (x) { cart = []; }
    renderCart();
  });
  var toastTimer;
  function toast(text, withLink) {
    var t = $("toast"); t.textContent = "";
    t.appendChild(el("span", null, text));
    if (withLink) {
      var b = el("button", "toast-btn", "Sepete git →"); b.type = "button";
      b.onclick = function () { t.hidden = true; openCart(); };
      t.appendChild(b);
    }
    t.hidden = false; t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  function render(d) {
    tablodanRenkler(d);
    ekUrunler(d);
    // Fotoğrafı olmayan ürünler sitede gösterilmez (tabloda kalır, fotoğrafı eklenince görünür)
    d = Object.assign({}, d, { Urunler: (d.Urunler || []).filter(function (p) { return photoUrl(p.foto); }) });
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
    renderHome(d.Urunler || []);
    renderCart();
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
      a.setAttribute("aria-haspopup", "true"); a.setAttribute("aria-expanded", "false");
      a.insertAdjacentHTML("beforeend", '<span class="chev-hit"><svg class="chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5"/></svg></span>');
      a.addEventListener("click", function (e) {
        // Başlığa tıklayınca kategorinin tüm ürünleri açılır; telefonda oka dokununca panel açılır
        if (!canHover() && e.target.closest(".chev-hit")) { e.preventDefault(); togglePanel(a, c.name, href); }
        else closePanel();
      });
      a.addEventListener("mouseenter", function () { if (canHover()) { clearTimeout(state.panelOff); openPanel(a, c.name, href); } });
      a.addEventListener("mouseleave", function () { if (canHover()) state.panelOff = setTimeout(closePanel, 250); });
      bar.appendChild(a);
      var withPhoto = products.filter(function (p) { return p.kategori === c.name && photoUrl(p.foto); })[0];
      cards.appendChild(tile(href, c.name, c.count + " ürün", withPhoto && withPhoto.foto));
    });
    cards.appendChild(tile("#urunler", "Tüm Ürünler", products.length + " ürün", "", "all"));
  }
  /* ---------- menüde açılan ürün paneli ---------- */
  function canHover() { return window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches; }
  var panel = $("catPanel");
  function closePanel() {
    if (panel.hidden) return;
    panel.hidden = true; state.panelCat = null;
    document.querySelectorAll(".cat-link").forEach(function (l) { l.setAttribute("aria-expanded", "false"); });
  }
  function openPanel(link, name, href) {
    if (state.panelCat === name && !panel.hidden) return;
    state.panelCat = name;
    var items = ((state.data && state.data.Urunler) || []).filter(function (p) { return p.kategori === name; });
    panel.textContent = "";
    var inner = el("div", "wrap cat-panel-inner");
    var head = el("div", "cat-panel-head");
    head.appendChild(el("strong", null, name));
    var all = el("a", "cat-panel-all", "Hepsini gör (" + items.length + ") →"); all.href = href;
    all.onclick = function () { closePanel(); };
    head.appendChild(all);
    inner.appendChild(head);
    var grid = el("div", "cat-panel-grid");
    items.forEach(function (p) {
      var b = el("button", "cat-panel-item"); b.type = "button";
      var im = el("img"); im.src = photoUrl(p.foto); im.alt = ""; im.loading = "lazy"; im.referrerPolicy = "no-referrer";
      var t = el("span", "cat-panel-txt");
      t.appendChild(el("span", "cat-panel-name", p.ad || ""));
      if (p.renkler && p.renkler.length > 1) t.appendChild(el("small", null, p.renkler.length + " " + optWord(p)));
      b.appendChild(im); b.appendChild(t);
      b.onclick = function () { closePanel(); searchBox.value = p.ad || ""; showResults(p.ad || ""); };
      grid.appendChild(b);
    });
    inner.appendChild(grid);
    panel.appendChild(inner);
    panel.hidden = false;
    document.querySelectorAll(".cat-link").forEach(function (l) { l.setAttribute("aria-expanded", String(l === link)); });
  }
  function togglePanel(link, name, href) {
    if (state.panelCat === name && !panel.hidden) closePanel(); else openPanel(link, name, href);
  }
  panel.addEventListener("mouseenter", function () { clearTimeout(state.panelOff); });
  panel.addEventListener("mouseleave", function () { if (canHover()) state.panelOff = setTimeout(closePanel, 250); });
  document.addEventListener("click", function (e) {
    if (!panel.hidden && !panel.contains(e.target) && !(e.target.closest && e.target.closest(".cat-link"))) closePanel();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closePanel(); });
  window.addEventListener("hashchange", closePanel);

  var VIEWS = ["siparis", "hakkimizda"];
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
      $("urunBaslik").textContent = state.query ? "“" + state.query + "” için sonuçlar" : (cat === "Tümü" ? "Tüm ürünler" : cat);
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

  route(false);
  $("year").textContent = new Date().getFullYear();
  /* ---------- ürün arama (öneri listesi) ---------- */
  var findList = $("findList"), searchBox = $("search");
  function matches(q) {
    q = norm(q); if (!q || !state.data) return [];
    return (state.data.Urunler || []).filter(function (p) { return fits(p, q); });
  }
  function closeFind() { findList.hidden = true; searchBox.setAttribute("aria-expanded", "false"); }
  function showResults(q) {
    state.query = q; closeFind();
    if (location.hash === "#urunler") route(true);
    else location.hash = "urunler";
    searchBox.blur();
  }
  function suggest() {
    var q = searchBox.value.trim(), list = matches(q);
    findList.textContent = "";
    if (!q) { closeFind(); return; }
    if (!list.length) findList.appendChild(el("p", "find-empty", "Bu isimde ürün bulamadık. Bize WhatsApp'tan sorabilirsin!"));
    list.slice(0, 6).forEach(function (p) {
      var a = el("button", "find-item"); a.type = "button"; a.setAttribute("role", "option");
      var im = el("img"); im.src = photoUrl(p.foto); im.alt = ""; im.referrerPolicy = "no-referrer";
      var t = el("span", "find-txt"); t.appendChild(el("strong", null, p.ad || "")); t.appendChild(el("small", null, p.kategori || ""));
      a.appendChild(im); a.appendChild(t);
      a.onclick = function () { searchBox.value = p.ad || ""; showResults(p.ad || ""); };
      findList.appendChild(a);
    });
    if (list.length > 6) {
      var more = el("button", "find-more", list.length + " ürünün hepsini gör →"); more.type = "button";
      more.onclick = function () { showResults(q); };
      findList.appendChild(more);
    }
    findList.hidden = false; searchBox.setAttribute("aria-expanded", "true");
  }
  searchBox.addEventListener("input", function () {
    if (!$("urunler").classList.contains("view-off") && state.data) {
      state.query = searchBox.value.trim();
      $("urunBaslik").textContent = state.query ? "“" + state.query + "” için sonuçlar" : "Tüm ürünler";
      renderProducts(state.data.Urunler || []);
    }
    suggest();
  });
  // Menüden ya da bir bağlantıdan başka sayfaya geçince arama temizlenir
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href^='#'], [data-home]");
    if (a && state.query) { state.query = ""; searchBox.value = ""; if (location.hash === a.getAttribute("href")) route(false); }
  }, true);
  searchBox.addEventListener("focus", function () { if (searchBox.value.trim()) suggest(); });
  $("findForm").addEventListener("submit", function (e) { e.preventDefault(); var q = searchBox.value.trim(); if (q) showResults(q); });
  document.addEventListener("click", function (e) { if (!$("findForm").contains(e.target)) closeFind(); });
  $("findForm").addEventListener("keydown", function (e) {
    var items = [].slice.call(findList.querySelectorAll("button")), i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { closeFind(); searchBox.focus(); }
    else if (e.key === "ArrowDown" && !findList.hidden) { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    else if (e.key === "ArrowUp" && !findList.hidden) { e.preventDefault(); (i > 0 ? items[i - 1] : searchBox).focus(); }
  });

  var cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch (e) {}
  if (cached && cfg.SHEET_ID && cached.id === cfg.SHEET_ID) render(cached.data);

  function start(left) {
    loadAll().then(function (d) {
      // Önce tablonun kendi hâlini sakla (sitedeki ek ürünler önbelleğe karışmasın)
      if (cfg.SHEET_ID) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ id: cfg.SHEET_ID, data: d })); } catch (e) {} }
      render(d);
    }).catch(function () {
      if (!state.data) {
        $("notice").textContent = left ? "Bağlantı yavaş, ürünler yükleniyor…" : "Ürünler yüklenemedi. İnternetini kontrol edip sayfayı yenile.";
        $("notice").hidden = false;
      }
      if (left) setTimeout(function () { start(left - 1); }, 4000);
    });
  }
  start(4);
})();
