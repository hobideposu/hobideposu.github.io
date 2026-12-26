// Hobi Deposu yönetim paneli
// window.PANEL.URL doluysa bilgiler Google tablosuna kaydedilir (Panel.gs üzerinden).
// Boşsa deneme çalışır: bilgiler yalnızca bu tarayıcıda durur.
{
const $ = id => document.getElementById(id);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const kopya = v => JSON.parse(JSON.stringify(v));
const norm = v => String(v ?? "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

/* ---------- depo ---------- */
const URL_ = (window.PANEL || {}).URL || "", GERCEK = !!URL_;
const depo = {
  db: null,
  ac() {
    return new Promise(tamam => {
      setTimeout(tamam, 2000); // iPhone bazen hiç yanıt vermiyor; panel onsuz da açılsın
      try {
        const r = indexedDB.open(GERCEK ? "hobi-panel" : "hobi-panel-deneme", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => { this.db = r.result; tamam(); };
        r.onerror = r.onblocked = () => tamam();
      } catch { tamam(); }
    });
  },
  oku(k) {
    return new Promise(tamam => {
      if (!this.db) return tamam(undefined);
      const r = this.db.transaction("kv").objectStore("kv").get(k);
      r.onsuccess = () => tamam(r.result);
      r.onerror = () => tamam(undefined);
    });
  },
  yaz(k, v) {
    return new Promise(tamam => {
      if (!this.db) return tamam(false);
      try {
        const t = this.db.transaction("kv", "readwrite");
        t.objectStore("kv").put(v, k);
        t.oncomplete = () => tamam(true);
        t.onerror = t.onabort = () => tamam(false);
      } catch { tamam(false); }
    });
  }
};

const ILK_AYAR = { canli: false, duyuru: "", kargoLimit: "1500", whatsapp: "" };
let urunler = [], ayar = {}, yayinlar = [], taslak = null, girildi = false, anahtar = "";
let arama = "", kategori = "", vitrinKat = "", mesgul = false;
// Seçenek türü tabloda ayrı bir sütun istemesin diye adın başında durur: "Model: İstiridye"
function secenekCoz(p) {
  const model = /^model\s*:\s*/i;
  if (!p.renkler.some(r => model.test(r.ad))) return p;
  return { ...p, secenek: "Model", renkler: p.renkler.map(r => ({ ...r, ad: r.ad.replace(model, "") })) };
}
const secenekYaz = p => p.secenek === "Model" ? { ...p, renkler: p.renkler.map(r => ({ ...r, ad: "Model: " + r.ad })) } : p;
const SECENEK = {
  Renk: { ad: "renk", baslik: "Renkler", bu: "Bu rengi kaldır", o: "o rengi", ayni: "Aynı renk", adsiz: "rengin", uzun: 30, ornek: "Renk adı" },
  Model: { ad: "model", baslik: "Modeller", bu: "Bu modeli kaldır", o: "o modeli", ayni: "Aynı model", adsiz: "modelin", uzun: 23, ornek: "Model adı" }
};
const secenek = p => SECENEK[p.secenek] || SECENEK.Renk;
// Aynı adlı ürünler: Google betiği iki ürünün adı birebir aynıysa kaydetmiyor. Ada görünmeyen
// karakterler (U+200B) ekleyip ayırıyoruz; panel ve site okurken bunları siler.
const GIZLI = "\u200B";
const adAyir = p => ({ ...p, ad: p.ad.split(GIZLI).join(""), gizli: p.ad.split(GIZLI).length - 1 });
const ayniAdlilar = p => urunler.filter(x => x.id !== p.id && norm(x.ad) === norm(p.ad));
function adYaz(p) {
  const dolu = ayniAdlilar(p).map(x => x.gizli || 0);
  let n = (urunler.find(x => x.id === p.id) || p).gizli || 0;
  if (dolu.includes(n)) for (n = 0; dolu.includes(n); n++);
  return { ...p, ad: p.ad + GIZLI.repeat(n) };
}
// Sitedeki sekmeler (app.js'teki listeyle aynı olmalı) ve kapatılan kategorilerin yeni yeri
const KATEGORILER = ["İpler", "Hobi Malzemeleri"], KAPANAN = { "canta malzemeleri": "Hobi Malzemeleri" };
const kategoriAdi = k => KAPANAN[norm(k)] || k;
function al(v) { urunler = v.urunler.map(p => adAyir(secenekCoz({ ...p, kategori: kategoriAdi(p.kategori) }))); ayar = { ...ILK_AYAR, ...v.ayar }; yayinlar = v.yayinlar || []; }

/* ---------- kayıt: gerçek panelde Google tablosu, denemede bu tarayıcı ---------- */
async function iste(is, bilgi = {}) {
  let c;
  const dur = new AbortController(), sure = setTimeout(() => dur.abort(), is === "foto" ? 120000 : 45000);
  try {
    // Düz yazı olarak gider: Google betikleri başka türlüsünü kabul etmez
    const r = await fetch(URL_, { method: "POST", body: JSON.stringify({ is, anahtar, ...bilgi }), signal: dur.signal });
    c = await r.json();
  } catch { throw new Error("Bağlantı kurulamadı. İnternetini kontrol edip yeniden dene."); }
  finally { clearTimeout(sure); }
  if (c.tamam) return c;
  if (c.kod === "oturum") { cikisYap(); throw new Error("Güvenlik için yeniden giriş yapman gerekiyor."); }
  throw new Error(c.hata || "Bir sorun çıktı. Yeniden dene.");
}
const YEREL = {
  urunKaydet({ urun }) {
    const i = urunler.findIndex(p => p.id === urun.id);
    if (i >= 0) { urunler[i] = urun; return; }
    const yer = urunler.findIndex(p => p.kategori === urun.kategori);
    urunler.splice(yer < 0 ? urunler.length : yer, 0, { ...urun, id: urun.id || "y" + Date.now() });
  },
  urunSil({ id }) { urunler = urunler.filter(p => p.id !== id); },
  stok({ id, stok }) { urunler.find(p => p.id === id).stok = stok; },
  ayarKaydet(b) { ayar = { ...ayar, ...b.ayar }; },
  yayinKaydet(b) { yayinlar = b.yayinlar; }
};
// Kaydeder ve güncel bilgiyi alır. Başarısızsa ekrandaki bilgi değişmez, false döner.
async function kaydetIste(is, bilgi) {
  if (mesgul) return false;
  mesgul = true;
  document.body.classList.add("mesgul");
  try {
    if (GERCEK) al((await iste(is, bilgi.urun ? { urun: adYaz(secenekYaz(bilgi.urun)) } : bilgi)).veri);
    else {
      YEREL[is](kopya(bilgi));
      if (!await depo.yaz("veri", { urunler, ayar, yayinlar })) bildir("Bu tarayıcı değişikliği saklayamadı. Sayfa kapanınca kaybolabilir.");
    }
    return true;
  } catch (e) { bildir(e.message); return false; }
  finally { mesgul = false; document.body.classList.remove("mesgul"); }
}

/* ---------- yardımcılar ---------- */
function renkKodu(ad) {
  const n = norm(ad), K = window.RENK_KODLARI;
  if (!n) return "#fff";
  if (K[n]) return K[n];
  const k = Object.keys(K).sort((a, b) => b.length - a.length).find(k => ` ${n} `.includes(` ${k} `));
  return k ? K[k] : "conic-gradient(#E8336B,#E9C21F,#2E9B4F,#2F6FD6,#6A2DBF,#E8336B)";
}
// "7,5", "1.250", "1.250,00 TL" -> sayı; boş -> null; anlaşılmazsa NaN
function fiyatSayi(v) {
  let t = String(v ?? "").replace(/tl|₺|\s/gi, "");
  if (!t) return null;
  if (!/^[\d.,]+$/.test(t)) return NaN;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return n > 0 ? n : NaN;
}
function fiyatYaz(v) {
  const n = fiyatSayi(v);
  return n ? n.toLocaleString("tr-TR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " TL" : "";
}
// Tablodaki adres -> ekranda açılacak adres
const yeniFoto = new Map(); // az önce yüklenenler, Google hazırlayana kadar telefondan gösterilir
function goster(v) {
  if (!v || v.startsWith("data:")) return v || "";
  if (yeniFoto.has(v)) return yeniFoto.get(v);
  const m = v.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/);
  if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w800`;
  return /^https:/.test(v) ? v : "../" + v;
}
const kapak = p => p.foto || (p.renkler.find(r => r.foto) || {}).foto || "";
const kategoriler = () => [...new Set([...KATEGORILER, ...urunler.map(p => p.kategori).filter(Boolean)])];

let bildirimSaat;
function bildir(yazi, geriAl) {
  const b = $("bildirim"), d = b.querySelector("button");
  b.querySelector("span").textContent = yazi;
  d.hidden = !geriAl;
  d.onclick = () => { b.classList.remove("acik"); geriAl(); };
  b.classList.add("acik");
  clearTimeout(bildirimSaat);
  bildirimSaat = setTimeout(() => b.classList.remove("acik"), geriAl ? 8000 : 3500);
}
function sor(baslik, yazi, evet, yap) {
  $("onayBaslik").textContent = baslik;
  $("onayYazi").textContent = yazi;
  $("onayEvet").textContent = evet;
  $("onayEvet").onclick = () => { $("onay").close(); yap(); };
  $("onayHayir").onclick = () => $("onay").close();
  $("onay").showModal();
}

/* ---------- fotoğraf ---------- */
// Seçme düğmesi, kutunun üstünü kaplayan gerçek dosya alanıdır: iPhone, kodla açılan gizli alanı her zaman açmıyor.
const fotoAlani = (id, hedef, etiket) => `<input type="file" accept="image/*" id="${id}" data-foto-hedef="${hedef}" aria-label="${esc(etiket)}">`;
function resimYukle(adres) {
  return new Promise((tamam, olmadi) => {
    const im = new Image();
    im.onload = () => tamam(im);
    im.onerror = () => olmadi(new Error("resim açılamadı"));
    im.src = adres;
  });
}
function dosyaOku(dosya) {
  return new Promise((tamam, olmadi) => {
    const o = new FileReader();
    o.onload = () => tamam(o.result);
    o.onerror = () => olmadi(o.error);
    o.readAsDataURL(dosya);
  });
}
async function kucult(dosya) {
  const url = URL.createObjectURL(dosya);
  try {
    const im = await resimYukle(url).catch(async () => resimYukle(await dosyaOku(dosya)));
    const o = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(im.naturalWidth * o);
    c.height = Math.round(im.naturalHeight * o);
    const x = c.getContext("2d");
    x.fillStyle = "#fff";
    x.fillRect(0, 0, c.width, c.height);
    x.drawImage(im, 0, 0, c.width, c.height);
    const foto = c.toDataURL("image/jpeg", .82);
    if (!foto.startsWith("data:image/jpeg")) throw new Error("resim küçültülemedi");
    return foto;
  } finally { URL.revokeObjectURL(url); }
}
document.addEventListener("change", async e => {
  const hedef = e.target.dataset.fotoHedef, d = hedef && e.target.files[0], t = taslak;
  if (!d || !t) return;
  const hata = hedef === "ana" ? "fotoHata" : "renkHata";
  $(hata).textContent = "";
  e.target.parentNode.classList.add("hazirlaniyor");
  try {
    const foto = await kucult(d);
    if (hedef === "ana") t.foto = foto;
    else { const r = t.renkler.find(r => r.no === Number(hedef)); if (r) r.foto = foto; }
    if (t !== taslak) return;
    taslakDegisti();
    if (sayfa() === "duzenle") formCiz();
  } catch (h) {
    console.error(h);
    if (t !== taslak || sayfa() !== "duzenle") return;
    formCiz();
    $(hata).textContent = `Bu fotoğraf açılamadı (${d.type || "türü belli değil"}). Başka bir fotoğraf dene.`;
  }
});

/* ---------- ürün listesi ---------- */
function listeEkrani() {
  const yarim = taslak && taslak.degisti;
  $("ekran").innerHTML = `
    <div class="ust"><h1>Ürünler</h1><button type="button" class="ana" data-is="yeni">Yeni ürün ekle</button></div>
    ${yarim ? `<div class="yarim"><p><b>${esc(taslak.ad || "Adsız ürün")}</b> yarım kaldı, kaydedilmedi.</p>
      <button type="button" class="yazili" data-is="devam">Devam et</button><button type="button" class="yazili" data-is="taslakSil">Vazgeç</button></div>` : ""}
    <input id="arama" type="search" placeholder="Ürün ara" aria-label="Ürün ara" value="${esc(arama)}">
    <div class="cipler" id="cipler"></div>
    <ul id="liste"></ul>
    <p class="not" id="bos"></p>`;
  $("arama").oninput = e => { arama = e.target.value; listeCiz(); };
  listeCiz();
}
function cipler(secili, is) {
  return ["", ...kategoriler()].map(k => `<button type="button" data-is="${is}" data-k="${esc(k)}" aria-pressed="${k === secili}">${esc(k || "Hepsi")}</button>`).join("");
}
function listeCiz() {
  if (kategori && !kategoriler().includes(kategori)) kategori = "";
  $("cipler").innerHTML = cipler(kategori, "kategori");
  const l = urunler.filter(p => (!kategori || p.kategori === kategori) && norm(p.ad).includes(norm(arama)));
  $("liste").innerHTML = l.map(p => {
    const f = kapak(p), renk = p.renkler.length;
    return `<li class="${p.stok ? "" : "yok"}"><button type="button" class="urun" data-is="ac" data-id="${esc(p.id)}">
      ${f ? `<img class="kare" src="${esc(goster(f))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="kare">Fotoğraf yok</span>`}
      <span><b>${esc(p.ad)}</b>${p.aciklama && ayniAdlilar(p).length ? `<span>${esc(p.aciklama)}</span>` : ""}<span class="fiyat">${esc(fiyatYaz(p.fiyat) || "Fiyat yazılmadı")}</span>
      ${f ? (renk ? `<span>${renk} ${secenek(p).ad}</span>` : "") : `<span class="uyari">Sitede görünmez</span>`}</span></button>
      <label class="anahtar"><input type="checkbox" data-stok="${esc(p.id)}" ${p.stok ? "checked" : ""} aria-label="${esc(p.ad)} stokta"><span>${p.stok ? "Stokta" : "Tükendi"}</span></label></li>`;
  }).join("");
  $("bos").textContent = l.length ? "" : urunler.length ? "Aramana uyan ürün yok." : "Henüz ürün yok. “Yeni ürün ekle” ile başla.";
}

/* ---------- ürün formu ---------- */
let renkNo = 0;
function taslakAc(p) {
  taslak = p ? kopya(p) : { id: "", ad: "", kategori: kategori || "Hobi Malzemeleri", aciklama: "", fiyat: "", foto: "", stok: true, renkler: [] };
  if (p) taslak.fiyat = fiyatYaz(p.fiyat).replace(" TL", "");
  taslak.renkler.forEach(r => r.no = ++renkNo);
  taslak.degisti = false;
}
let taslakSaat;
function taslakDegisti() {
  taslak.degisti = true;
  clearTimeout(taslakSaat);
  taslakSaat = setTimeout(() => depo.yaz("taslak", taslak), 300);
}
function taslakBitti() {
  taslak = null;
  clearTimeout(taslakSaat);
  depo.yaz("taslak", null);
}
function formCiz() {
  const t = taslak, S = secenek(t), kat = kategoriler(), yeniKat = t.yeniKategori;
  $("ekran").innerHTML = `
  <form id="form" novalidate>
    <h1>${t.id ? "Ürünü düzenle" : "Yeni ürün"}</h1>
    <div class="alan">
      <div id="anaFoto" class="fotoSec ${t.foto ? "dolu" : ""}">
        ${t.foto ? `<img src="${esc(goster(t.foto))}" alt="">` : `<span>Fotoğraf ekle<small>Telefonundan seç ya da çek</small></span>`}${fotoAlani("anaFotoSec", "ana", t.foto ? "Fotoğrafı değiştir" : "Fotoğraf ekle")}</div>
      ${t.foto ? `<p class="not">Değiştirmek için fotoğrafa dokun.</p>` : ""}
      <p class="hata" id="fotoHata" role="alert"></p>
    </div>
    <div class="alan"><label for="ad">Ürün adı</label>
      <input id="ad" value="${esc(t.ad)}" maxlength="70" autocomplete="off" placeholder="Örneğin Ahşap Düğme"><p class="hata" id="adHata" role="alert"></p></div>
    <div class="alan"><label for="fiyat">Fiyat</label>
      <div class="fiyatKutu"><input id="fiyat" value="${esc(t.fiyat)}" inputmode="decimal" autocomplete="off" placeholder="40"><span>TL</span></div>
      <p class="hata" id="fiyatHata" role="alert"></p></div>
    <div class="alan"><label for="kat">Kategori</label>
      <select id="kat">${kat.map(k => `<option ${!yeniKat && k === t.kategori ? "selected" : ""}>${esc(k)}</option>`).join("")}<option value="+" ${yeniKat ? "selected" : ""}>Yeni kategori aç</option></select>
      <input id="yeniKat" ${yeniKat ? "" : "hidden"} value="${esc(yeniKat ? t.kategori : "")}" maxlength="40" autocomplete="off" placeholder="Yeni kategorinin adı" aria-label="Yeni kategorinin adı"><p class="hata" id="katHata" role="alert"></p></div>
    <div class="alan"><label for="aciklama">Açıklama</label>
      <textarea id="aciklama" rows="2" maxlength="300" placeholder="Boş bırakabilirsin. Örneğin 2 cm">${esc(t.aciklama)}</textarea><p class="hata" id="aciklamaHata" role="alert"></p></div>
    <div class="alan"><h2>Seçenekler</h2><p class="not">Ürünün tek çeşidi varsa boş bırak.</p>
      <div class="cipler">${["Renk", "Model"].map(k => `<button type="button" data-is="secenek" data-k="${k}" aria-pressed="${SECENEK[k] === S}">${SECENEK[k].baslik}</button>`).join("")}</div>
      <p class="not">Fotoğraf eklersen müşteri ${S.o} seçince fotoğraf değişir.</p>
      <div id="renkler">${t.renkler.map(r => `
        <div class="renk" data-no="${r.no}">
          <div class="renkFoto fotoSec">${r.foto ? `<img src="${esc(goster(r.foto))}" alt="">` : "Fotoğraf ekle"}${fotoAlani("renkFoto" + r.no, r.no, (r.ad || S.ornek) + " fotoğrafı")}</div>
          <div class="renkAd ${S === SECENEK.Model ? "sade" : ""}"><i style="background:${esc(renkKodu(r.ad))}"></i><input id="renk${r.no}" data-renkad value="${esc(r.ad)}" maxlength="${S.uzun}" autocomplete="off" placeholder="${S.ornek}" aria-label="${S.ornek}"></div>
          <label class="anahtar"><input type="checkbox" data-renkstok ${r.stok ? "checked" : ""}><span>${r.stok ? "Stokta" : "Tükendi"}</span></label>
          <button type="button" class="yazili" data-is="renkSil">${S.bu}</button>
        </div>`).join("")}</div>
      <p class="hata" id="renkHata" role="alert"></p>
      <div><button type="button" class="ikinci" data-is="renkEkle">${S === SECENEK.Model ? "Model" : "Renk"} ekle</button></div></div>
    <div class="satir"><div><span class="etiket">Stokta var</span><p class="not">Kapatırsan sitede “Tükendi” yazar.</p></div>
      <label class="anahtar"><input id="stok" type="checkbox" ${t.stok ? "checked" : ""} aria-label="Stokta var"><span>${t.stok ? "Stokta" : "Tükendi"}</span></label></div>
    ${t.id ? `<div><button type="button" class="yazili" data-is="urunSil">Ürünü sil</button></div>` : ""}
    <div class="kaydet"><button type="button" class="ikinci" data-is="vazgec">Vazgeç</button><button class="ana">Kaydet</button></div>
  </form>`;
  $("form").oninput = formOku;
  $("form").onsubmit = e => { e.preventDefault(); kaydet(); };
}
function formOku(e) {
  const t = taslak, h = e.target;
  if (h.type === "file") return;
  if (h.id === "ad" || h.id === "fiyat" || h.id === "aciklama") t[h.id] = h.value;
  if (h.id === "kat") {
    t.yeniKategori = h.value === "+";
    t.kategori = t.yeniKategori ? "" : h.value;
    $("yeniKat").hidden = !t.yeniKategori;
    if (t.yeniKategori) { $("yeniKat").value = ""; $("yeniKat").focus(); }
  }
  if (h.id === "yeniKat") t.kategori = h.value;
  if (h.id === "stok") { t.stok = h.checked; h.nextElementSibling.textContent = h.checked ? "Stokta" : "Tükendi"; }
  const kutu = h.closest(".renk");
  if (kutu) {
    const r = t.renkler.find(r => r.no == kutu.dataset.no);
    if ("renkad" in h.dataset) { r.ad = h.value; kutu.querySelector("i").style.background = renkKodu(r.ad); }
    if ("renkstok" in h.dataset) { r.stok = h.checked; h.nextElementSibling.textContent = h.checked ? "Stokta" : "Tükendi"; }
  }
  taslakDegisti();
}
async function kaydet() {
  const t = taslak, eski = urunler.find(p => p.id === t.id), hatalar = [];
  const hata = (id, alan, yazi) => { $(id).textContent = yazi; if (yazi) hatalar.push(alan); };
  const ad = t.ad.trim(), kat = kategoriAdi(t.kategori.trim()), n = fiyatSayi(t.fiyat);
  const dolu = t.renkler.filter(r => r.ad.trim() || r.foto);
  const adlar = dolu.map(r => norm(r.ad));
  hata("fotoHata", "anaFotoSec", t.foto || dolu.some(r => r.foto) ? "" : "Bir fotoğraf ekle. Fotoğrafsız ürün sitede görünmez.");
  hata("adHata", "ad", ad ? "" : "Ürünün adını yaz.");
  hata("fiyatHata", "fiyat", n === null ? "Fiyatı yaz." : Number.isNaN(n) ? "Fiyatı sadece rakamla yaz. Örneğin 40 ya da 7,50" : "");
  hata("katHata", "yeniKat", kat ? "" : "Yeni kategorinin adını yaz.");
  // Aynı ad olabilir; o zaman ürünleri açıklama ayırır (sepette ve siparişte de yazar)
  const acik = norm(t.aciklama), ayni = ad ? ayniAdlilar({ id: t.id, ad }) : [];
  const degismedi = eski && norm(eski.ad) === norm(ad) && norm(eski.aciklama) === acik;
  hata("aciklamaHata", "aciklama", degismedi || !ayni.length ? "" :
    !acik ? "Bu adda bir ürün daha var. Karışmasın diye buraya farkını yaz. Örneğin 20 cm" :
    ayni.some(p => norm(p.aciklama) === acik) ? "Aynı adlı öteki üründe de bu açıklama yazıyor. Farkını yaz. Örneğin 20 cm" : "");
  const kotu = dolu.find((r, i) => !r.ad.trim() || adlar.indexOf(norm(r.ad)) !== i);
  hata("renkHata", kotu ? "renk" + kotu.no : "", kotu ? (kotu.ad.trim() ? `${secenek(t).ayni} iki kere yazılmış.` : `Fotoğrafını eklediğin ${secenek(t).adsiz} adını yaz.`) : "");
  if (hatalar.length) {
    const h = $(hatalar[0]);
    h.focus({ preventScroll: true });
    h.scrollIntoView({ block: "center" });
    return;
  }
  const mevcut = kategoriler().find(k => norm(k) === norm(kat));
  const p = {
    id: t.id, ad, kategori: mevcut || kat, aciklama: t.aciklama.trim(), fiyat: fiyatYaz(t.fiyat), foto: t.foto, fotolar: t.fotolar || [], stok: t.stok, secenek: t.secenek || "Renk",
    renkler: dolu.map(r => ({ ad: r.ad.trim(), foto: r.foto, stok: r.stok }))
  };
  const d = $("form").querySelector("button.ana");
  $("form").inert = true;
  try {
    if (GERCEK) {
      const yeni = [t, ...dolu].filter(x => x.foto.startsWith("data:"));
      for (const [i, x] of yeni.entries()) {
        d.textContent = yeni.length > 1 ? `Fotoğraf yükleniyor ${i + 1}/${yeni.length}` : "Fotoğraf yükleniyor";
        const veri = x.foto, { foto } = await iste("foto", { ad: x === t ? ad : `${ad} ${x.ad}`, foto: veri });
        yeniFoto.set(foto, veri);
        x.foto = foto; // yarıda kalırsa bir daha yüklenmez
        taslakDegisti();
      }
      p.foto = t.foto;
      p.renkler = dolu.map(r => ({ ad: r.ad.trim(), foto: r.foto, stok: r.stok }));
    }
    // Ek fotoğraflı üründe ilk fotoğraf ana fotoğrafla aynı kalır
    if (p.fotolar.length) p.fotolar = [p.foto, ...p.fotolar.slice(1)].filter(Boolean);
    d.textContent = "Kaydediliyor";
    if (!await kaydetIste("urunKaydet", { urun: p })) return;
  } catch (e) { bildir(e.message); return; }
  finally { if (d.isConnected) { $("form").inert = false; d.textContent = "Kaydet"; } }
  taslakBitti();
  arama = ""; kategori = "";
  git("urunler");
  bildir(eski ? "Kaydedildi" : `${ad} eklendi. Vitrin’den bakabilirsin.`);
}
function urunSil() {
  const p = urunler.find(p => p.id === taslak.id);
  if (!p) return taslakBirak(() => git("urunler"));
  sor("Ürün silinsin mi?", `${p.ad} siteden kalkar. Yalnızca bittiyse silmek yerine “Tükendi” yapabilirsin.`, "Sil", async () => {
    if (!await kaydetIste("urunSil", { id: p.id })) return;
    taslakBitti();
    git("urunler");
    bildir("Ürün silindi", async () => { if (await kaydetIste("urunKaydet", { urun: p })) ciz(); });
  });
}

/* ---------- canlı yayın ---------- */
const GUNLER = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
let yeniYayin = { tur: "hafta", gun: "Pazartesi", tarih: "", saat: "", konu: "" };
// Sıradaki yayının zamanı. Site de böyle hesaplar: başladıktan sonra bir saat listede kalır.
function yayinZamani(y) {
  const [s, d] = y.saat.split(":").map(Number), simdi = new Date();
  if (y.tarih) { const [a, b, c] = y.tarih.split("-").map(Number); return new Date(a, b - 1, c, s, d); }
  const z = new Date(simdi.getFullYear(), simdi.getMonth(), simdi.getDate(), s, d);
  const gun = GUNLER.findIndex(g => norm(g) === norm(y.gun));
  z.setDate(z.getDate() + ((gun + 1) % 7 - z.getDay() + 7) % 7);
  if (z.getTime() + 36e5 < simdi.getTime()) z.setDate(z.getDate() + 7);
  return z;
}
const gecti = y => y.tarih && yayinZamani(y).getTime() + 36e5 < Date.now();
const tarihYaz = z => [z.getFullYear(), String(z.getMonth() + 1).padStart(2, "0"), String(z.getDate()).padStart(2, "0")].join("-");
function yayinAdi(y) {
  if (!y.tarih) return `Her ${y.gun} ${y.saat}`;
  const z = yayinZamani(y);
  return `${z.getDate()} ${AYLAR[z.getMonth()]} ${GUNLER[(z.getDay() + 6) % 7]} ${y.saat}`;
}
const siraliYayin = () => yayinlar.map((y, i) => ({ y, i, z: yayinZamani(y) })).sort((a, b) => gecti(a.y) - gecti(b.y) || a.z - b.z);
function yayinEkrani() {
  const l = siraliYayin(), n = yeniYayin, ilk = l.find(x => !gecti(x.y));
  $("ekran").innerHTML = `
  <form id="form" novalidate>
    <h1>Canlı yayın</h1>
    <div class="satir"><div><span class="etiket">Şu an yayındayım</span><p class="not">Açınca sitenin üstünde yazar. Yayın bitince kapat.</p></div>
      <label class="anahtar"><input id="canli" type="checkbox" ${ayar.canli ? "checked" : ""} aria-label="Şu an yayındayım"><span>${ayar.canli ? "Açık" : "Kapalı"}</span></label></div>
    <div class="alan"><h2>Yayın takvimi</h2>
      ${l.length ? `<ul id="yayinlar">${l.map(x => `<li><div><b>${esc(yayinAdi(x.y))}</b>${x.y.konu ? `<span>${esc(x.y.konu)}</span>` : ""}
        ${x === ilk ? `<span class="siradaki">Sitede sıradaki yayın olarak görünür</span>` : gecti(x.y) ? `<span>Geçti, sitede görünmez</span>` : ""}</div>
        <button type="button" class="yazili" data-is="yayinSil" data-i="${x.i}" aria-label="${esc(yayinAdi(x.y))} yayınını kaldır">Kaldır</button></li>`).join("")}</ul>`
      : `<p class="not">Takvimde yayın yok. Aşağıdan ekleyince sitede geri sayım çıkar.</p>`}</div>
    <div class="alan yeniYayin"><h2>Yayın ekle</h2>
      <div class="cipler"><button type="button" data-is="yayinTur" data-k="hafta" aria-pressed="${n.tur === "hafta"}">Her hafta</button><button type="button" data-is="yayinTur" data-k="tek" aria-pressed="${n.tur === "tek"}">Bir kere</button></div>
      <div class="ikili">
        ${n.tur === "hafta" ? `<div class="alan"><label for="yGun">Gün</label><select id="yGun">${GUNLER.map(g => `<option ${g === n.gun ? "selected" : ""}>${g}</option>`).join("")}</select></div>`
        : `<div class="alan"><label for="yTarih">Tarih</label><input id="yTarih" type="date" value="${esc(n.tarih)}"></div>`}
        <div class="alan"><label for="ySaat">Saat</label><input id="ySaat" type="time" value="${esc(n.saat)}"></div></div>
      <div class="alan"><label for="yKonu">Konu</label><input id="yKonu" maxlength="60" autocomplete="off" value="${esc(n.konu)}" placeholder="Boş bırakabilirsin. Örneğin Yeni ipler"></div>
      <p class="hata" id="yayinHata" role="alert"></p>
      <button class="ana">Yayını ekle</button></div>
  </form>`;
  $("form").oninput = e => {
    const k = { yGun: "gun", yTarih: "tarih", ySaat: "saat", yKonu: "konu" }[e.target.id];
    if (k) n[k] = e.target.value;
  };
  $("canli").onchange = async e => {
    const acik = e.target.checked;
    if (await kaydetIste("ayarKaydet", { ayar: { canli: acik } })) bildir(acik ? "Sitede yayında görünüyorsun" : "Yayın yazısı kalktı");
    if (sayfa() === "yayin") yayinEkrani();
  };
  $("form").onsubmit = async e => {
    e.preventDefault();
    const y = { gun: n.tur === "hafta" ? n.gun : "", tarih: n.tur === "tek" ? n.tarih : "", saat: n.saat.slice(0, 5), konu: n.konu.trim() };
    const hata = n.tur === "tek" && !y.tarih ? "Tarihi seç." : !y.saat ? "Saati seç." : gecti(y) ? "Bu tarih geçmiş. İleri bir tarih seç."
      : yayinlar.some(b => b.saat === y.saat && b.tarih === y.tarih && norm(b.gun) === norm(y.gun)) ? "Bu yayın zaten takvimde var." : "";
    $("yayinHata").textContent = hata;
    if (hata) return;
    if (!await kaydetIste("yayinKaydet", { yayinlar: [...yayinlar, y] })) return;
    yeniYayin = { ...n, tarih: "", konu: "" };
    if (sayfa() === "yayin") yayinEkrani();
    bildir(`${yayinAdi(y)} eklendi`);
  };
}

/* ---------- vitrin ---------- */
function vitrinEkrani() {
  if (vitrinKat && !kategoriler().includes(vitrinKat)) vitrinKat = "";
  const l = urunler.filter(p => kapak(p) && (!vitrinKat || p.kategori === vitrinKat));
  const limit = fiyatYaz(ayar.kargoLimit), sonraki = siraliYayin().find(x => !gecti(x.y));
  $("ekran").innerHTML = `
    <div class="ust"><h1>Müşterinin gördüğü</h1></div>
    <div class="dukkan">
      ${ayar.canli ? `<p class="canli">Şu an Instagram’da canlı yayındayız</p>` : ""}
      ${limit ? `<p class="kargo">Site siparişlerinde ${esc(limit)} üzeri kargo bedava</p>` : ""}
      ${ayar.duyuru.trim() ? `<p class="duyuru">${esc(ayar.duyuru)}</p>` : ""}
      ${sonraki ? `<p class="duyuru">Sıradaki canlı yayın: ${esc(yayinAdi({ ...sonraki.y, tarih: tarihYaz(sonraki.z) }))}</p>` : ""}
      <div class="raflar"><div class="cipler">${cipler(vitrinKat, "vitrinKat")}</div>
      <div class="kartlar">${l.map(p => {
        const renk = p.renkler.filter(r => r.stok);
        return `<article class="kart ${p.stok ? "" : "tukendi"}"><img src="${esc(goster(kapak(p)))}" alt="${esc(p.ad)}" loading="lazy" referrerpolicy="no-referrer">
        <h3>${esc(p.ad)}</h3>${p.aciklama ? `<p>${esc(p.aciklama)}</p>` : ""}
        <p class="fiyat">${esc(p.stok ? fiyatYaz(p.fiyat) : "Tükendi")}</p>
        ${renk.length ? `<div class="noktalar ${p.secenek === "Model" ? "yazi" : ""}">${renk.map(r => `<button type="button" data-is="nokta" data-foto="${esc(goster(r.foto || kapak(p)))}" aria-pressed="false" aria-label="${esc(r.ad)}" title="${esc(r.ad)}">${p.secenek === "Model" ? esc(r.ad) : `<i style="background:${esc(renkKodu(r.ad))}"></i>`}</button>`).join("")}</div>` : ""}</article>`;
      }).join("")}</div></div>
    </div>
    <p class="not">Bu, sitenin sade bir örneği. ${GERCEK ? `<a href="../">Gerçek siteyi aç</a>` : "Gerçek sitenin görünüşü değişmeyecek."}</p>`;
}

/* ---------- dükkân ayarları ---------- */
function dukkanEkrani() {
  $("ekran").innerHTML = `
  <form id="form" novalidate>
    <h1>Dükkân</h1>
    <div class="alan"><label for="duyuru">Duyuru</label><input id="duyuru" maxlength="120" autocomplete="off" value="${esc(ayar.duyuru)}" placeholder="Örneğin Yeni ipler geldi"><p class="not">Sitenin üstünde yazar. Boş bırakırsan görünmez.</p></div>
    <div class="alan"><label for="kargoLimit">Kaç TL üzeri kargo bedava?</label><div class="fiyatKutu"><input id="kargoLimit" inputmode="numeric" autocomplete="off" value="${esc(ayar.kargoLimit)}"><span>TL</span></div><p class="not">Boş bırakırsan kargo yazısı kalkar.</p><p class="hata" id="limitHata" role="alert"></p></div>
    <div class="alan"><label for="whatsapp">WhatsApp numarası</label><input id="whatsapp" inputmode="tel" maxlength="25" autocomplete="off" value="${esc(ayar.whatsapp)}" placeholder="05xx xxx xx xx"><p class="not">Siparişler bu numaraya gelir.</p><p class="hata" id="waHata" role="alert"></p></div>
    <button class="ana">Kaydet</button>
    <div class="satir">${GERCEK ? "<span></span>" : `<button type="button" class="yazili" data-is="sifirla">Denemeyi başa al</button>`}<button type="button" class="yazili" data-is="cikis">Çıkış yap</button></div>
  </form>`;
  $("form").onsubmit = async e => {
    e.preventDefault();
    const n = fiyatSayi($("kargoLimit").value), wa = $("whatsapp").value.trim(), hane = wa.replace(/\D/g, "").length;
    const kotu = n !== null && !Number.isInteger(n), waKotu = wa && (hane < 10 || hane > 13);
    $("limitHata").textContent = kotu ? "Kuruşsuz, sadece rakam yaz. Örneğin 1500" : "";
    $("waHata").textContent = waKotu ? "Numara eksik ya da fazla görünüyor. Örneğin 05xx xxx xx xx" : "";
    if (kotu) return $("kargoLimit").focus();
    if (waKotu) return $("whatsapp").focus();
    if (await kaydetIste("ayarKaydet", { ayar: { duyuru: $("duyuru").value.trim(), kargoLimit: n === null ? "" : String(n), whatsapp: wa } })) bildir("Kaydedildi. Vitrin’den bakabilirsin.");
  };
}

/* ---------- gezinme ---------- */
const SAYFALAR = { urunler: listeEkrani, yayin: yayinEkrani, vitrin: vitrinEkrani, dukkan: dukkanEkrani, duzenle: formCiz };
function sayfa() {
  const s = location.hash.slice(1);
  return SAYFALAR[s] && (s !== "duzenle" || taslak) ? s : "urunler";
}
function git(s) { if (location.hash === "#" + s) ciz(); else location.hash = s; }
function ciz() {
  $("yukleniyor").hidden = true;
  $("giris").hidden = girildi;
  $("panel").hidden = !girildi;
  if (!girildi) return;
  const s = sayfa();
  document.querySelectorAll("#sekmeler a").forEach(a => {
    if (a.hash === "#" + (s === "duzenle" ? "urunler" : s)) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  SAYFALAR[s]();
  scrollTo(0, 0);
}
const ANAHTAR = GERCEK ? "hobi-panel-anahtar" : "hobi-panel-giris";
function hatirla(v) { try { v ? localStorage.setItem(ANAHTAR, v) : localStorage.removeItem(ANAHTAR); } catch {} }
function cikisYap() { girildi = false; anahtar = ""; hatirla(""); $("sifre").value = ""; ciz(); }

function taslakBirak(sonra) {
  if (taslak && taslak.degisti) sor("Değişiklikler silinsin mi?", "Kaydetmediğin bilgiler kaybolur.", "Kaydetmeden çık", () => { taslakBitti(); sonra(); });
  else { taslakBitti(); sonra(); }
}
const ISLER = {
  yeni: () => taslakBirak(() => { taslakAc(); git("duzenle"); }),
  ac: d => {
    if (taslak && taslak.degisti && taslak.id === d.id) return git("duzenle");
    taslakBirak(() => { taslakAc(urunler.find(p => p.id === d.id)); git("duzenle"); });
  },
  devam: () => git("duzenle"),
  taslakSil: () => taslakBirak(ciz),
  vazgec: () => taslakBirak(() => git("urunler")),
  kategori: d => { kategori = d.k; listeCiz(); },
  vitrinKat: d => { vitrinKat = d.k; vitrinEkrani(); },
  yenile: () => location.reload(),
  secenek: d => {
    taslak.secenek = d.k;
    taslak.renkler.forEach(r => r.ad = r.ad.slice(0, SECENEK[d.k].uzun));
    taslakDegisti(); formCiz();
  },
  renkEkle: () => { taslak.renkler.push({ no: ++renkNo, ad: "", foto: "", stok: true }); taslakDegisti(); formCiz(); $("renk" + renkNo).focus(); },
  renkSil: (d, b) => { const no = Number(b.closest(".renk").dataset.no); taslak.renkler = taslak.renkler.filter(r => r.no !== no); taslakDegisti(); formCiz(); },
  urunSil,
  nokta: (d, b) => {
    const k = b.closest(".kart"), secili = b.getAttribute("aria-pressed") === "true";
    k.querySelectorAll(".noktalar button").forEach(x => x.setAttribute("aria-pressed", x === b && !secili));
    const im = k.querySelector("img");
    im.dataset.kapak ||= im.getAttribute("src");
    im.src = secili ? im.dataset.kapak : d.foto;
  },
  yayinTur: d => { yeniYayin.tur = d.k; yayinEkrani(); },
  yayinSil: async d => {
    const eski = yayinlar.slice(), y = yayinlar[d.i];
    if (!await kaydetIste("yayinKaydet", { yayinlar: yayinlar.filter((_, i) => i !== Number(d.i)) })) return;
    if (sayfa() === "yayin") yayinEkrani();
    bildir(`${yayinAdi(y)} kaldırıldı`, async () => { if (await kaydetIste("yayinKaydet", { yayinlar: eski })) ciz(); });
  },
  kurAc: () => { $("girisForm").hidden = true; $("kurForm").hidden = false; $("kod").focus(); },
  kurKapat: () => { $("kurForm").hidden = true; $("girisForm").hidden = false; },
  sifirla: () => sor("Deneme başa alınsın mı?", "Burada eklediğin ürünler silinir, ilk hâline döner. Gerçek siten etkilenmez.", "Başa al", () => {
    al({ urunler: kopya(window.BASLANGIC), ayar: {}, yayinlar: [] });
    taslakBitti(); depo.yaz("veri", { urunler, ayar, yayinlar });
    git("urunler"); bildir("Deneme başa alındı");
  }),
  cikis: () => { if (GERCEK) iste("cikis").catch(() => {}); cikisYap(); }
};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-is]");
  if (b) ISLER[b.dataset.is](b.dataset, b);
});
document.addEventListener("change", async e => {
  const id = e.target.dataset.stok;
  if (!id) return;
  const oldu = await kaydetIste("stok", { id, stok: e.target.checked });
  if (sayfa() === "urunler" && $("liste")) listeCiz();
  if (oldu) bildir(urunler.find(p => p.id === id)?.stok ? "Stokta olarak kaydedildi" : "Tükendi olarak kaydedildi");
});

/* ---------- giriş ---------- */
function girisOldu(c) { anahtar = c.anahtar; hatirla(anahtar); al(c.veri); girildi = true; ciz(); }
async function girisDene(form, hata, yap) {
  const b = form.querySelector("button.ana"), yazi = b.textContent;
  hata.textContent = ""; b.disabled = true; b.textContent = "Bekle";
  try { await yap(); form.reset(); } catch (e) { hata.textContent = e.message; }
  b.disabled = false; b.textContent = yazi;
}
$("girisForm").onsubmit = e => {
  e.preventDefault();
  girisDene(e.target, $("girisHata"), async () => {
    if (GERCEK) return girisOldu(await iste("giris", { sifre: $("sifre").value }));
    if (norm($("sifre").value) !== "deneme") throw new Error("Şifre yanlış. Deneme şifresi: deneme");
    girildi = true; hatirla("1"); ciz();
  });
};
$("kurForm").onsubmit = e => {
  e.preventDefault();
  girisDene(e.target, $("kurHata"), async () => {
    const s = $("yeniSifre").value;
    if (!$("kod").value.trim()) throw new Error("Kurulum kodunu yaz.");
    if (s.length < 8) throw new Error("Şifre en az 8 karakter olsun.");
    if (s !== $("yeniSifre2").value) throw new Error("İki şifre aynı değil.");
    girisOldu(await iste("kur", { kod: $("kod").value, sifre: s, hazir: window.HAZIR || [] }));
    ISLER.kurKapat();
    bildir("Şifren hazır. Panel artık sitene bağlı.");
  });
};
addEventListener("hashchange", ciz);

(async () => {
  $("denemeSerit").hidden = GERCEK;
  $("sifreNot").hidden = GERCEK;
  $("kurAc").hidden = !GERCEK;
  await depo.ac();
  taslak = await depo.oku("taslak") || null;
  if (taslak) taslak.kategori = kategoriAdi(taslak.kategori);
  if (taslak) renkNo = Math.max(0, ...taslak.renkler.map(r => r.no));
  let kayit = null;
  try { kayit = localStorage.getItem(ANAHTAR); } catch {}
  if (!GERCEK) {
    // "urunler" ve "ayar": denemenin ilk hâlinde ayrı ayrı saklanıyordu
    al(await depo.oku("veri") || { urunler: await depo.oku("urunler") || kopya(window.BASLANGIC), ayar: await depo.oku("ayar") || {}, yayinlar: [] });
    girildi = kayit === "1";
    return ciz();
  }
  if (!kayit) {
    ciz();
    iste("durum").then(d => { if (!d.kurulu) ISLER.kurAc(); }, () => {});
    return;
  }
  anahtar = kayit;
  try { al((await iste("oku")).veri); girildi = true; }
  catch (e) {
    if (anahtar) { // bağlantı sorunu: giriş duruyor, şifre yeniden sorulmaz
      $("yukleniyor").querySelector("p").textContent = e.message;
      $("yukleniyor").querySelector("button").hidden = false;
      return;
    }
    $("girisHata").textContent = e.message;
  }
  ciz();
})();
}
