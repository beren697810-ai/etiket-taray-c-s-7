import {
  BEVERAGE_PRODUCTS,
  BeverageProduct,
  E_CODE_DICTIONARY,
  ECodeInfo,
  findBeverageByBarcode,
  getBeverageOverallTrafficLight,
  TRAFFIC_LIGHT_META,
} from "../data/etiketData";
import { findCustomProductByBarcode } from "../data/products";
import {
  IngredientAnalysis,
  IngredientItem,
  ProductMap,
  ProductRecord,
  ResolvedAssistantMode,
} from "../types";

function normalizeSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ı/g, "i")
    .replace(/i̇/g, "i")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getExpertMechanismNote(code: string): string {
  switch (code) {
    case "E951":
      return "Aspartam (L-aspartil-L-fenilalanin metil ester) bağırsakta metanol, aspartik asit ve fenilalanine hidrolize olur. PKU hastalarında fenilalanin hidroksilaz (PAH) eksikliği nedeniyle birikim oluşur. EFSA tarafından belirlenen ADI değeri 40 mg/kg vücut ağırlığı/gün düzeyindedir.";
    case "E223":
      return "Sodyum metabisülfit sulu ortamda kükürt dioksit (SO₂) ve bisülfit iyonları açığa çıkararak enzimatik kararmayı ve mikrobiyal gelişimi inhibe eder. Sülfit duyarlılığı veya astımı olan kişilerde bronkospazm tetikleyebildiğinden AB (EC) No 1333/2008 ve TGK etiketleme kurallarına tabidir.";
    case "E200":
    case "E202":
      return "Sorbatlar pH < 6,5 aralığında dissosiye olmamış sorbik asit formuna geçerek küf ve maya hücre zarından içeri difüze olur ve hücre içi enzimleri inhibe eder (mikrobiyal inhibisyon). EFSA yeniden değerlendirmesinde grup ADI değeri 11 mg sorbik asit/kg vücut ağırlığı/gün olarak güncellenmiştir.";
    case "E211":
      return "Sodyum benzoat asidik ortamda (pH < 4,5) dissosiye olmamış benzoik aside dönüşerek mikrobiyal enerji metabolizmasını baskılar. Askorbik asit ile yüksek ısıda etkileşim riski formülasyon limitleriyle kontrol edilir; grup ADI değeri 5 mg/kg vücut ağırlığı/gün (benzoik asit eşdeğeri) olarak değerlendirilir.";
    case "E330":
    case "E296":
    case "E338":
      return "Asitlik düzenleyiciler pKa ve pH tamponlama kapasitesiyle içeceğin asiditesini stabilize eder. İçecek pH'ı diş minesi hidroksiapatit kritik demineralizasyon eşiği (~pH 5,5) altına indiğinde sık maruziyet mine erozyonunu artırabilir; E338 ayrıca inorganik fosfor yüküne katkı yapar (EFSA fosfat grup ADI: 40 mg fosfor/kg/gün).";
    case "E450":
    case "E452":
      return "Difosfatlar ve polifosfatlar su tutma ve şelatlama mekanizmasıyla çalışır. Doğal organik fosfattan farklı olarak inorganik fosfat katkıları bağırsaktan yüksek oranda emildiğinden KBH hastalarında serum fosfat yükü açısından önemlidir (EFSA toplam fosfat ADI: 40 mg P/kg/gün).";
    case "E627":
    case "E631":
      return "5'-ribonükleotid tuzları glutamat reseptörleriyle sinerjik tat artışı sağlar; metabolizmada pürin yolağı üzerinden hipoksantin/ksantin aracılığıyla ürik aside dönüştüğünden hiperürisemi ve gut hastalarında izlenmelidir.";
    case "E322":
    case "E471":
    case "E442":
    case "E476":
      return "Emülgatörler hidrofilik ve lipofilik grupları sayesinde yağ-su ara yüzey gerilimini düşürerek (HLB dengesi) faz ayrışmasını engeller. TGK ve EFSA değerlendirmelerine göre izin verilen kullanım koşullarında güvenlidir; E322 kaynağında soya/yumurta alerjeni bildirimine tabidir.";
    default:
      return "TGK Gıda Katkı Maddeleri Yönetmeliği, AB (EC) No 1333/2008 Tüzüğü ve EFSA / JECFA güvenlik değerlendirmeleri kapsamında tanımlanan kabul edilebilir günlük alım (ADI) ve teknolojik kullanım limitleri dahilinde değerlendirilir.";
  }
}

export function extractECodesFromText(text: string): string[] {
  const found = new Set<string>();
  const codeRegex = /\be\s?(\d{3}[a-z]?)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = codeRegex.exec(text)) !== null) {
    const normalized = `e${match[1].toLowerCase()}`;
    const exactKey = Object.keys(E_CODE_DICTIONARY).find(
      (k) => k.toLowerCase() === normalized
    );
    if (exactKey) found.add(exactKey);
  }
  const normalizedInput = normalizeSearchText(text);
  for (const [code, info] of Object.entries(E_CODE_DICTIONARY)) {
    const cleanName = normalizeSearchText(info.name.split("(")[0]);
    if (cleanName.length >= 4 && normalizedInput.includes(cleanName)) {
      found.add(code);
    }
  }
  return Array.from(found);
}

const STOP_WORDS = new Set([
  "bu",
  "urun",
  "urunde",
  "urunun",
  "icinde",
  "icindekiler",
  "neler",
  "nedir",
  "ne",
  "var",
  "mi",
  "mu",
  "mı",
  "midir",
  "hakkinda",
  "bilgi",
  "ver",
  "analiz",
  "et",
  "barkod",
  "barkodu",
  "alerjen",
  "alerjeni",
  "kod",
  "kodu",
  "kodlari",
  "sade",
  "dille",
  "ozetle",
  "nasil",
  "uygun",
  "icin",
  "ve",
  "ile",
  "veya",
  "kadar",
  "gunluk",
  "tuketim",
  "dikkat",
]);

function findProductMentionInQuestion(
  question: string,
  customProducts?: ProductMap
): {
  beverage?: BeverageProduct;
  custom?: { barcode: string; record: ProductRecord };
} {
  // 1. Check for barcode sequences inside the question
  const barcodeMatches = question.match(/\b\d[\d\s\-]{5,18}\d\b/g) || [];
  for (const candidate of barcodeMatches) {
    const bev = findBeverageByBarcode(candidate);
    if (bev) return { beverage: bev };
    if (customProducts) {
      const cust = findCustomProductByBarcode(customProducts, candidate);
      if (cust) return { custom: { barcode: cust.key, record: cust.record } };
    }
  }

  const normQ = normalizeSearchText(question);
  if (!normQ) return {};

  const queryTokens = normQ
    .split(" ")
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  let bestBev: BeverageProduct | undefined;
  let bestBevScore = 0;

  for (const item of BEVERAGE_PRODUCTS) {
    const normName = normalizeSearchText(item.name);
    const normBrand = normalizeSearchText(item.brand);
    let score = 0;

    if (normQ.includes(normName)) {
      score += 100 + normName.length;
    } else {
      const nameTokens = normName
        .split(" ")
        .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
      const matchedTokens = nameTokens.filter((nt) =>
        queryTokens.some((qt) => qt === nt || (qt.length >= 4 && nt.includes(qt)))
      );
      if (matchedTokens.length >= 2) {
        score += matchedTokens.length * 25;
      } else if (
        matchedTokens.length === 1 &&
        matchedTokens[0] !== normBrand &&
        matchedTokens[0].length >= 4
      ) {
        score += 20;
      } else if (normBrand.length >= 4 && queryTokens.includes(normBrand)) {
        score += 12;
      }
    }

    if (score > bestBevScore) {
      bestBevScore = score;
      bestBev = item;
    }
  }

  if (bestBev && bestBevScore >= 20) {
    return { beverage: bestBev };
  }

  if (customProducts) {
    let bestCustom: { barcode: string; record: ProductRecord } | undefined;
    let bestCustomScore = 0;
    for (const [key, rec] of Object.entries(customProducts)) {
      const normTitle = normalizeSearchText(rec.title);
      if (!normTitle) continue;
      let score = 0;
      if (normQ.includes(normTitle)) {
        score += 100;
      } else {
        const titleTokens = normTitle
          .split(" ")
          .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
        const matched = titleTokens.filter((tt) => queryTokens.includes(tt));
        if (matched.length >= 2) score += matched.length * 25;
        else if (matched.length === 1 && matched[0].length >= 5) score += 20;
      }
      if (score > bestCustomScore) {
        bestCustomScore = score;
        bestCustom = { barcode: key, record: rec };
      }
    }
    if (bestCustom && bestCustomScore >= 20) {
      return { custom: bestCustom };
    }
  }

  if (bestBev && bestBevScore >= 12) {
    return { beverage: bestBev };
  }

  return {};
}

function formatBeverageLocalBlock(
  product: BeverageProduct,
  question: string,
  resolvedMode: ResolvedAssistantMode
): string {
  const q = question.toLowerCase();
  const overall = getBeverageOverallTrafficLight(product);
  const overallMeta = TRAFFIC_LIGHT_META[overall.level];
  const allProductECodes = Array.from(
    new Set([...product.eCodes, ...(product.additionalECodes || [])])
  );

  const lines: string[] = [];

  if (resolvedMode === "expert") {
    lines.push(
      `**${product.name} | Bilimsel & Mevzuat Özeti (${product.verificationStatus})**`
    );
    lines.push(
      `• **Genel Renk Sınıfı (${overallMeta.colorName} · ${overallMeta.badgeLabel}):** ${overall.reason}`
    );
    lines.push(`• **İçindekiler:** ${product.ingredients.join(", ")}`);
    lines.push(
      `• **Alerjenler:** ${
        product.allergens.length > 0 ? product.allergens.join(", ") : "Yaygın alerjen bildirilmemiştir."
      }`
    );
    lines.push(
      `• **Besin & Kimyasal Profil (${product.servingLabel}):** ${product.nutrition
        .map((n) => `${n.label}: ${n.value}`)
        .join(" | ")}`
    );
    if (allProductECodes.length > 0) {
      lines.push(
        `• **Katkı Maddesi Mekanizmaları:**\n${allProductECodes
          .slice(0, 6)
          .map((c) => `  - **${c} (${E_CODE_DICTIONARY[c]?.name || c}):** ${getExpertMechanismNote(c)}`)
          .join("\n")}`
      );
    }
    lines.push(
      `• **Mevzuat & Doğrulama:** Türk Gıda Kodeksi (TGK), T.C. Tarım ve Orman Bakanlığı GKGM, EFSA, JECFA ve AB (EC) No 1333/2008 çerçevesine dayanır. Durum: **${product.verificationStatus}**${
        product.verificationStatus === "Ambalaj Kontrolü Gerekli"
          ? " (üretim partisine göre farklılık ihtimali nedeniyle fiziksel ambalaj doğrulanmalıdır)."
          : "."
      }`
    );
    return lines.join("\n\n");
  }

  if (q.includes("fenil") || q.includes("pku")) {
    lines.push(
      `**Fenilketonüri (PKU) Uyarısı Ne Demek?**\nAspartam (E951) içeren ürünlerde bu uyarı yasal olarak yer alır. Aspartam sindirildiğinde fenilalanin adlı amino asidi açığa çıkarır. PKU adlı nadir kalıtsal metabolizma hastalığı olan kişiler fenilalanini parçalayamadığı için bu ürünleri tüketmemelidir; bu nedenle **Kırmızı (Özel Dikkat)** rengini alır.`
    );
  }

  lines.push(
    `**${product.name}** (${overallMeta.colorName} · ${overallMeta.badgeLabel}): ${overall.reason}`
  );
  lines.push(`**İçindekiler:** ${product.ingredients.join(", ")}`);

  if (allProductECodes.length > 0) {
    const eSummary = allProductECodes
      .slice(0, 6)
      .map((code) => {
        const info = E_CODE_DICTIONARY[code];
        if (!info) return `• **${code}**`;
        const meta = TRAFFIC_LIGHT_META[info.trafficLight];
        return `• **${info.code} (${info.name})** [${meta.colorName}]: ${info.whatItDoes}`;
      })
      .join("\n");
    lines.push(`**E-Kodları & Anlamları:**\n${eSummary}`);
  }

  lines.push(
    `**Alerjen Bilgisi:** ${
      product.allergens.length > 0
        ? product.allergens.join(" · ")
        : "Yaygın alerjen bildirilmemiştir (üretim hattı çapraz bulaşma notu için etiketi kontrol edin)."
    }`
  );

  lines.push(
    `**Besin Değerleri (${product.servingLabel}):**\n${product.nutrition
      .map((n) => `• **${n.label}:** ${n.value}`)
      .join("\n")}`
  );

  if (product.precautions.length > 0) {
    lines.push(`**Nelere Dikkat Edilmeli?**\n• ${product.precautions.join("\n• ")}`);
  }
  if (product.nutritionalBenefits) {
    lines.push(`**Besinsel Faydaları:** ${product.nutritionalBenefits}`);
  }
  if (product.packVariants && product.packVariants.length > 0 && (q.includes("barkod") || q.includes("hacim") || q.includes("ambalaj"))) {
    lines.push(
      `**Kayıtlı Ambalaj & Barkodlar:** ${product.packVariants
        .map(
          (v) =>
            `${v.volume} (${
              v.barcodes.length > 0
                ? v.barcodes.join(" / ")
                : "Doğrulanmadı"
            })`
        )
        .join(", ")}`
    );
  }

  return lines.join("\n\n");
}

function formatECodesBlock(
  codes: string[],
  resolvedMode: ResolvedAssistantMode
): string {
  const lines: string[] = [];
  codes.slice(0, 4).forEach((code) => {
    const info: ECodeInfo = E_CODE_DICTIONARY[code];
    const meta = TRAFFIC_LIGHT_META[info.trafficLight];
    if (resolvedMode === "expert") {
      lines.push(
        `**${info.code} – ${info.name} | Uzman Değerlendirmesi (${meta.colorName} · ${meta.badgeLabel})**`
      );
      lines.push(
        `• **Teknolojik & Biyokimyasal Mekanizma:** ${getExpertMechanismNote(info.code)}`
      );
      lines.push(
        `• **Fonksiyon & Toksikolojik/Klinik Not:** ${info.whatItDoes} ${info.whatToWatchOutFor}`
      );
      lines.push(
        `• **Dayanak & Mevzuat Çerçevesi:** Türk Gıda Kodeksi (TGK) Gıda Katkı Maddeleri Yönetmeliği (T.C. Tarım ve Orman Bakanlığı GKGM), AB (EC) No 1333/2008 Tüzüğü, EFSA ve JECFA standartları.`
      );
    } else {
      lines.push(
        `**${info.code} – ${info.name} (${meta.colorName} · ${meta.badgeLabel})**`
      );
      lines.push(`• **Renk Nedeni:** ${info.trafficLightReason}`);
      lines.push(`• **Ne İşe Yarar?** ${info.whatItDoes}`);
      lines.push(`• **Besinsel Etkisi:** ${info.nutritionalImpact}`);
      lines.push(`• **Nelere Dikkat Edilmeli?** ${info.whatToWatchOutFor}`);
      if (info.comparisonNote) {
        lines.push(`• **Karşılaştırma Notu:** ${info.comparisonNote}`);
      }
    }
  });
  return lines.join("\n\n");
}

export interface LocalInstantOverviewResult {
  matched: boolean;
  text: string;
  matchedLabel?: string;
}

export function buildLocalInstantOverview(
  question: string,
  product?: BeverageProduct | null,
  customTitle?: string,
  customDesc?: string,
  resolvedMode: ResolvedAssistantMode = "simple",
  customProducts?: ProductMap
): LocalInstantOverviewResult {
  const matchedCodes = extractECodesFromText(question);
  const mention = findProductMentionInQuestion(question, customProducts);

  const blocks: string[] = [];
  let matchedLabel: string | undefined;

  if (matchedCodes.length > 0) {
    blocks.push(formatECodesBlock(matchedCodes, resolvedMode));
    matchedLabel = matchedCodes.join(", ");
  }

  const targetBeverage = mention.beverage || product || null;
  if (targetBeverage) {
    blocks.push(formatBeverageLocalBlock(targetBeverage, question, resolvedMode));
    matchedLabel = matchedLabel || targetBeverage.name;
  } else if (mention.custom) {
    const cust = mention.custom;
    const custCodes = extractECodesFromText(cust.record.desc);
    blocks.push(
      `**${cust.record.title}** (Barkod: ${cust.barcode})\n**Kayıtlı İçindekiler & Notlar:** ${
        cust.record.desc || "İçerik metni girilmemiş."
      }`
    );
    if (custCodes.length > 0) {
      blocks.push(formatECodesBlock(custCodes, resolvedMode));
    }
    matchedLabel = matchedLabel || cust.record.title;
  } else if (
    customTitle &&
    customTitle !== "EtiketRehberi Asistanı" &&
    customTitle !== "E Kodları Sözlüğü Asistanı" &&
    customDesc
  ) {
    const custCodes = extractECodesFromText(customDesc);
    blocks.push(
      `**${customTitle}**\n**Kayıtlı İçerik & Notlar:** ${customDesc}`
    );
    if (custCodes.length > 0) {
      blocks.push(formatECodesBlock(custCodes, resolvedMode));
    }
    matchedLabel = matchedLabel || customTitle;
  }

  if (blocks.length > 0) {
    return {
      matched: true,
      text: blocks.join("\n\n"),
      matchedLabel,
    };
  }

  return {
    matched: false,
    text: "",
  };
}

export function buildLocalAssistantReply(
  question: string,
  product?: BeverageProduct | null,
  customTitle?: string,
  customDesc?: string,
  resolvedMode: ResolvedAssistantMode = "simple",
  customProducts?: ProductMap
): string {
  const instant = buildLocalInstantOverview(
    question,
    product,
    customTitle,
    customDesc,
    resolvedMode,
    customProducts
  );

  if (instant.matched) {
    return `${instant.text}\n\n_Not: Yerel ürün ve E-kodu veri tabanından yanıtlandı. Kişisel alerji veya özel sağlık durumlarınız için fiziksel ambalaj etiketini kontrol ediniz._`;
  }

  const sampleNames = BEVERAGE_PRODUCTS.slice(0, 4)
    .map((p) => p.name)
    .join(", ");

  const hint =
    resolvedMode === "expert"
      ? `**Yerel Bilgi Tabanı (Uzman Modu):** Merak ettiğiniz bir E-kodunu (ör. **E951**, **E223**, **E338**, **E450**) veya kayıtlı bir ürünü/barkodu (ör. ${sampleNames}) yazın; biyokimyasal mekanizma, EFSA/JECFA ADI yaklaşımı ve TGK / (EC) 1333/2008 mevzuat çerçevesiyle hemen yanıtlayayım.`
      : `**Yerel Bilgi Tabanı:** Doğrudan bir ürün adı, barkod numarası (ör. ${sampleNames}) veya E-kodu (ör. **E330**, **E951**, **E407**, **E202**) yazarsanız içindekiler, alerjenler ve E-kodu anlamlarını anında gösterebilirim.`;

  return `${hint}\n\n_Not: Kişisel alerji veya özel sağlık durumlarınız için her zaman fiziksel ambalaj etiketini kontrol ediniz._`;
}

const KNOWN_ALLERGEN_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Süt / Laktoz", regex: /\b(süt|sut|laktoz|peynir|yoğurt|yogurt|krema|peynir altı)\b/i },
  { label: "Gluten / Buğday", regex: /\b(gluten|buğday|bugday|arpa|çavdar|yulaf)\b/i },
  { label: "Soya (Lesitin dahil)", regex: /\b(soya|soy)\b/i },
  { label: "Yumurta", regex: /\b(yumurta)\b/i },
  { label: "Sert Kabuklu Meyveler (Fındık/Badem)", regex: /\b(fındık|findik|badem|ceviz|antep fıstığı)\b/i },
  { label: "Yer Fıstığı", regex: /\b(yer fıstığı|yer fistigi)\b/i },
  { label: "Sülfit (E220–E228)", regex: /\b(sülfit|sulfit|e223|metabisülfit)\b/i },
  { label: "Fenilalanin Kaynağı (Aspartam E951 - PKU)", regex: /\b(aspartam|e951|fenilalanin)\b/i },
];

export function buildLocalIngredientAnalysis(
  barcode: string,
  title: string,
  desc: string
): IngredientAnalysis {
  const combined = `${title}\n${desc}`;
  const matchedCodes = extractECodesFromText(combined);
  const catalogMatch =
    (barcode ? findBeverageByBarcode(barcode) : undefined) ||
    findProductMentionInQuestion(title).beverage;

  const ingredients: IngredientItem[] = [];
  const addedNames = new Set<string>();

  const codesToDescribe = Array.from(
    new Set([...matchedCodes, ...(catalogMatch?.eCodes || [])])
  );

  for (const code of codesToDescribe) {
    const info = E_CODE_DICTIONARY[code];
    if (!info) continue;
    const cautionLevel =
      info.trafficLight === "red"
        ? "alerjen"
        : info.trafficLight === "yellow"
        ? "dikkat"
        : "normal";
    const name = `${info.code} (${info.name})`;
    addedNames.add(name.toLowerCase());
    ingredients.push({
      name,
      category: info.group,
      meaning: `${info.whatItDoes} ${info.whatToWatchOutFor}`.trim(),
      cautionLevel,
    });
  }

  // Also parse listed plain ingredients from desc if present
  const rawParts = desc
    .replace(/^İçindekiler:\s*/i, "")
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 60);

  for (const part of rawParts.slice(0, 12)) {
    const lower = part.toLowerCase();
    if (/^e\s?\d{3}/i.test(part)) continue;
    if (Array.from(addedNames).some((n) => n.includes(lower))) continue;
    if (lower.startsWith("alerjen") || lower.startsWith("nutri-score")) continue;

    let cautionLevel: "normal" | "dikkat" | "alerjen" = "normal";
    let category = "Bileşen";
    let meaning = "Ürün formülünde yer alan temel bileşen veya aroma bileşeni.";

    if (/(şeker|fruktoz|glikoz şurubu|mısır şurubu)/i.test(part)) {
      cautionLevel = "dikkat";
      category = "Şeker / Tatlandırıcı";
      meaning = "Tat ve enerji sağlar; günlük şeker alımı dengesi açısından porsiyon kontrolü önerilir.";
    } else if (/(kafein)/i.test(part)) {
      cautionLevel = "dikkat";
      category = "Uyarıcı Bileşen";
      meaning = "Merkezi sinir sistemini uyarır; çocuklar, hamileler ve kafeine duyarlı kişilerde miktar dikkate alınmalıdır.";
    } else if (/(süt|laktoz|buğday|gluten|soya|fındık|yumurta)/i.test(part)) {
      cautionLevel = "alerjen";
      category = "Potansiyel Alerjen";
      meaning = "Yaygın gıda alerjenleri grubunda yer alır; ilgili duyarlılığı olan tüketiciler ambalaj alerjen bildirimini kontrol etmelidir.";
    }

    addedNames.add(lower);
    ingredients.push({
      name: part,
      category,
      meaning,
      cautionLevel,
    });
  }

  if (ingredients.length === 0 && catalogMatch) {
    for (const ing of catalogMatch.ingredients) {
      ingredients.push({
        name: ing,
        category: "Kayıtlı Bileşen",
        meaning: "Kayıtlı ürün veri tabanında yer alan bileşen.",
        cautionLevel: "normal",
      });
    }
  }

  const allergens = new Set<string>(catalogMatch?.allergens || []);
  for (const p of KNOWN_ALLERGEN_PATTERNS) {
    if (p.regex.test(combined)) {
      allergens.add(p.label);
    }
  }

  const summary = catalogMatch
    ? `${catalogMatch.name} için yerel veri tabanında kayıtlı ${ingredients.length} bileşen ve E-kodu profili listelenmektedir.`
    : ingredients.length > 0
    ? `${title} için girilen etiket metninden ${ingredients.length} bileşen / E-kodu yerel sözlük üzerinden çözümlendi.`
    : `${title} için henüz ayrıntılı içindekiler listesi bulunmuyor; ambalaj üzerindeki içindekiler metnini düzenleyerek veya fotoğrafını yükleyerek detaylandırabilirsiniz.`;

  return {
    summary,
    ingredients,
    allergens: Array.from(allergens),
    usageAndStorage:
      catalogMatch?.precautions[0] ||
      "Serin ve kuru yerde saklayınız; son tüketim tarihi ve parti bazlı alerjen uyarıları için fiziksel ambalaj etiketini kontrol ediniz.",
    suggestedQuestions: [
      `${title} içindeki E-kodları ne anlama geliyor?`,
      `${title} alerjen veya özel dikkat gerektirir mi?`,
      "Günlük tüketimde nelere dikkat etmeliyim?",
    ],
  };
}
