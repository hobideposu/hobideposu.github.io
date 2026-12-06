// =============================================================
//  HOBİ DEPOSU – SİTE AYARLARI
//  Burada sadece SHEET_ID'yi değiştirmen yeterli.
// =============================================================
window.HOBI_CONFIG = {
  // Google E-Tablo adresindeki uzun kod:
  // https://docs.google.com/spreadsheets/d/  >>>BU KISIM<<<  /edit
  // Boş bırakırsan site örnek verilerle açılır.
  SHEET_ID: "1m8zp1nokqdBaHaEzSVr7EXIS4D1dVxqSnWeVbzQBvhs",

  // Toptan satış başvuru formu (Google Form). Boşsa başvurular WhatsApp'tan gönderilir.
  TOPTAN_FORM: {
    url: "",      // https://docs.google.com/forms/d/e/.../formResponse
    fields: { vergi: "", adsoyad: "", dukkan: "", adres: "", telefon: "" }
  }
};
