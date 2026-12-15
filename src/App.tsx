import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronRight,
  Database,
  FileText,
  Loader2,
  PackagePlus,
  ScanBarcode,
  ScanText,
  Search,
} from "lucide-react";
import { AssistantChatCore, AssistantContext } from "./components/AssistantChatCore";
import { AssistantSheet } from "./components/AssistantSheet";
import { BarcodeScanner } from "./components/BarcodeScanner";
import { BeverageDetailView } from "./components/BeverageDetailView";
import { BottomSheet } from "./components/BottomSheet";
import { ECodesDictionaryView } from "./components/ECodesDictionaryView";
import { OfflineIndicator } from "./components/OfflineIndicator";
import { ProductDetailView } from "./components/ProductDetailView";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { Toast, ToastMessage } from "./components/Toast";
import {
  BEVERAGE_PRODUCTS,
  BeverageProduct,
  CATEGORIES,
  cleanBarcodeString,
  E_CODE_DICTIONARY,
  ECodeInfo,
  findBeverageByBarcode,
  getBeverageOverallTrafficLight,
  normalizeBarcode,
  ProductCategory,
  REGULATORY_SOURCES,
  TRAFFIC_LIGHT_META,
} from "./data/etiketData";
import { TrafficLightBadge } from "./components/TrafficLightUI";
import {
  findCustomProductByBarcode,
  loadProducts,
  MAX_DESC_CHARS,
  saveProducts,
} from "./data/products";
import { IngredientAnalysis, ProductMap, ProductRecord } from "./types";
import { prepareLabelImageForApi } from "./utils/imageLabelHelper";

type AppView =
  | "home"
  | "beverage"
  | "customDetail"
  | "add"
  | "dictionary"
  | "assistant"
  | "sources";

export default function App() {
  const [customProducts, setCustomProducts] = useState<ProductMap>(() => loadProducts());
  const [view, setView] = useState<AppView>("home");

  // Active product selection
  const [selectedBeverage, setSelectedBeverage] = useState<BeverageProduct | null>(null);
  const [activeBarcode, setActiveBarcode] = useState<string>("");

  // Home screen filters
  const [selectedCategory, setSelectedCategory] = useState<"Tümü" | ProductCategory>("Tümü");
  const [searchQuery, setSearchQuery] = useState("");
  const [quickPickerOpen, setQuickPickerOpen] = useState(false);

  // Add-product & fallback search / label-photo OCR state (for unknown barcodes)
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [formError, setFormError] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupNotice, setLookupNotice] = useState("");
  const [fallbackSearchQuery, setFallbackSearchQuery] = useState("");
  const [labelOcrLoading, setLabelOcrLoading] = useState(false);
  const [labelOcrError, setLabelOcrError] = useState("");
  const fallbackLabelPhotoRef = useRef<HTMLInputElement | null>(null);

  // Slide-up AI Assistant sheet state
  const [assistantSheetOpen, setAssistantSheetOpen] = useState(false);
  const [queuedQuestion, setQueuedQuestion] = useState<string | null>(null);
  const [assistantFocus, setAssistantFocus] = useState<AssistantContext>({
    id: "general",
    title: "EtiketRehberi Asistanı",
    subtitle: "Gıda & içecek etiketleri hakkında her şeyi sorun",
    product: null,
    suggestedQuestions: [
      "E-kodlu bir ürün her zaman zararlı mıdır?",
      "Aspartam (E951) ve fenilketonüri uyarısı ne demek?",
      "E202 ile E200 arasında ne fark var?",
      "Meyve nektarı ile %100 meyve suyu arasındaki fark nedir?",
    ],
  });

  // Toast notifications
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = (text: string, tone: "success" | "error" | "info" = "success") => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const filteredBeverages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qCompact = cleanBarcodeString(searchQuery);
    const qDigits = normalizeBarcode(searchQuery);
    const hasDigitQuery = /^\d{3,}$/.test(qDigits);

    return BEVERAGE_PRODUCTS.filter((item) => {
      if (selectedCategory !== "Tümü" && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.barcode.includes(q) ||
        (hasDigitQuery &&
          Boolean(item.barcode) &&
          (cleanBarcodeString(item.barcode).includes(qCompact) ||
            normalizeBarcode(item.barcode).includes(qDigits))) ||
        (item.packVariants?.some(
          (v) =>
            v.volume.toLowerCase().includes(q) ||
            v.barcodes.some(
              (b) =>
                b.includes(q) ||
                (hasDigitQuery &&
                  (cleanBarcodeString(b).includes(qCompact) ||
                    normalizeBarcode(b).includes(qDigits)))
            )
        ) ?? false) ||
        item.eCodes.some((c) => c.toLowerCase().includes(q)) ||
        (item.additionalECodes?.some((c) => c.toLowerCase().includes(q)) ?? false) ||
        item.ingredients.some((ing) => ing.toLowerCase().includes(q))
      );
    });
  }, [selectedCategory, searchQuery]);

  const fallbackMatchedProducts = useMemo(() => {
    const q = fallbackSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return BEVERAGE_PRODUCTS.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.ingredients.some((ing) => ing.toLowerCase().includes(q))
    ).slice(0, 6);
  }, [fallbackSearchQuery]);

  const fallbackMatchedCustomProducts = useMemo(() => {
    const q = fallbackSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return Object.entries(customProducts)
      .filter(
        ([code, rec]) =>
          rec.title.toLowerCase().includes(q) ||
          rec.desc.toLowerCase().includes(q) ||
          code.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [fallbackSearchQuery, customProducts]);

  const openBeverageAnalysis = (
    product: BeverageProduct,
    scannedBarcode?: string
  ) => {
    setSelectedBeverage(product);
    setActiveBarcode(scannedBarcode || product.barcode);
    setQuickPickerOpen(false);
    setView("beverage");
  };

  const handleBarcodeDetected = (code: string) => {
    const compact = cleanBarcodeString(code);
    const normalized = normalizeBarcode(code);
    if (!compact || !normalized) return;

    const displayBarcode = compact || normalized;
    setActiveBarcode(displayBarcode);
    setFormError("");
    setLookupNotice("");
    setLabelOcrError("");
    setFallbackSearchQuery("");

    const matchedBeverage = findBeverageByBarcode(compact);
    if (matchedBeverage) {
      openBeverageAnalysis(matchedBeverage, displayBarcode);
      notify(`Ürün bulundu: ${matchedBeverage.name}`, "success");
      return;
    }

    const customMatch = findCustomProductByBarcode(customProducts, compact);
    if (customMatch) {
      setActiveBarcode(customMatch.key);
      setSelectedBeverage(null);
      setView("customDetail");
      notify(`Kayıtlı ürün açıldı: ${customMatch.record.title}`, "success");
      return;
    }

    setSelectedBeverage(null);
    setNewTitle("");
    setNewDesc("");
    setView("add");
  };

  const handleAnalyzeLabelPhoto = async (
    file: File,
    targetBarcode?: string,
    attempt = 0
  ) => {
    if (labelOcrLoading && attempt === 0) return;
    setLabelOcrLoading(true);
    setLabelOcrError("");
    setFormError("");

    const controller = new AbortController();
    let didTimeout = false;
    const timeoutId = window.setTimeout(() => {
      didTimeout = true;
      controller.abort();
    }, 25000);

    try {
      const prepared = await prepareLabelImageForApi(file);
      const res = await fetch("/api/ai/analyze-label-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: prepared.imageBase64,
          mimeType: prepared.mimeType,
          barcode: targetBarcode,
        }),
      });
      window.clearTimeout(timeoutId);
      const data = await res.json();
      if (!res.ok) {
        throw Object.assign(
          new Error(data.error || `HTTP ${res.status} yanıt hatası`),
          { retryable: data.retryable ?? (res.status >= 500 || res.status === 429) }
        );
      }

      const detectedTitle =
        typeof data.detectedProductName === "string" && data.detectedProductName.trim()
          ? data.detectedProductName.trim().slice(0, 150)
          : "Etiketten Okunan Ürün";
      const extractedText =
        typeof data.extractedIngredientsText === "string" &&
        data.extractedIngredientsText.trim()
          ? data.extractedIngredientsText.trim().slice(0, MAX_DESC_CHARS)
          : data.summary || "Etiketten okunan içerik.";

      const precomputedAnalysis: IngredientAnalysis = {
        summary: data.summary || "",
        ingredients: Array.isArray(data.ingredients) ? data.ingredients : [],
        allergens: Array.isArray(data.allergens) ? data.allergens : [],
        usageAndStorage: data.usageAndStorage || "",
        suggestedQuestions: Array.isArray(data.suggestedQuestions)
          ? data.suggestedQuestions
          : [],
      };

      const recordKey =
        targetBarcode && targetBarcode.trim()
          ? targetBarcode.trim()
          : `etiket-${Date.now()}`;

      const updated: ProductMap = {
        ...customProducts,
        [recordKey]: {
          title: detectedTitle,
          desc: extractedText,
          updatedAt: new Date().toISOString(),
          precomputedAnalysis,
        },
      };
      setCustomProducts(updated);
      saveProducts(updated);
      setActiveBarcode(recordKey);
      setSelectedBeverage(null);
      setView("customDetail");
      setLabelOcrLoading(false);
      notify("İçindekiler etiketi okundu, analiz açılıyor", "success");
    } catch (err) {
      window.clearTimeout(timeoutId);
      const reason = didTimeout
        ? "Bağlantı zaman aşımı (25 sn): Görsel analizi beklenenden uzun sürdü."
        : typeof navigator !== "undefined" && !navigator.onLine
        ? "İnternet bağlantısı çevrimdışı görünüyor."
        : err instanceof Error
        ? err.message
        : "Etiket fotoğrafı okunurken bağlantı gecikmesi oluştu.";

      const isRetryable =
        didTimeout ||
        (typeof err === "object" &&
        err !== null &&
        "retryable" in err
          ? Boolean((err as { retryable?: boolean }).retryable)
          : true);

      if (isRetryable && attempt < 1) {
        setLabelOcrError(`${reason} 3 saniye içinde otomatik tekrar deneniyor...`);
        window.setTimeout(() => {
          handleAnalyzeLabelPhoto(file, targetBarcode, attempt + 1);
        }, 3000);
        return;
      }

      setLabelOcrError(`${reason} Dilerseniz ürün adıyla arama yapabilir veya bilgileri manuel ekleyebilirsiniz.`);
      setLabelOcrLoading(false);
      notify(reason, "error");
    }
  };

  const openAssistantForBeverage = (
    product: BeverageProduct,
    question: string,
    focusLabel?: string
  ) => {
    setAssistantFocus({
      id: `bev-${product.id}`,
      title: product.name,
      subtitle: focusLabel ? `Odak: ${focusLabel}` : product.category,
      product,
      suggestedQuestions: product.quickQuestions,
    });
    setQueuedQuestion(question);
    setAssistantSheetOpen(true);
  };

  const openAssistantForECode = (info: ECodeInfo, askColorReason = false) => {
    const meta = TRAFFIC_LIGHT_META[info.trafficLight];
    setAssistantFocus({
      id: `ecode-${info.code}-${askColorReason ? "color" : "info"}`,
      title: `${info.code} – ${info.name}`,
      subtitle: `${info.group} · ${meta.colorName} (${meta.badgeLabel})`,
      product: null,
      customDesc: `Renk Sınıflandırması: ${meta.colorName} (${meta.badgeLabel}) — ${info.trafficLightReason} Ne İşe Yarar: ${info.whatItDoes} Besinsel Etkisi: ${info.nutritionalImpact} Nelere Dikkat Edilmeli: ${info.whatToWatchOutFor}`,
      suggestedQuestions: [
        `${info.code} neden ${meta.colorName} (${meta.badgeLabel}) rengini aldı?`,
        `${info.code} (${info.name}) hangi içeceklerde bulunur?`,
        `${info.code} için kimler özellikle dikkat etmeli?`,
      ],
    });
    setQueuedQuestion(
      askColorReason
        ? `${info.code} (${info.name}) neden ${meta.colorName} (${meta.badgeLabel}) rengini aldı? Bu ne anlama geliyor?`
        : `${info.code} (${info.name}) nedir? Günlük tüketimde nelere dikkat etmeliyim?`
    );
    setAssistantSheetOpen(true);
  };

  const openAssistantForCustomProduct = (
    barcode: string,
    record: ProductRecord,
    question: string,
    focusLabel?: string,
    suggestedQuestions?: string[]
  ) => {
    setAssistantFocus({
      id: `custom-${barcode}`,
      title: record.title,
      subtitle: focusLabel ? `Odak: ${focusLabel}` : `Barkod: ${barcode}`,
      product: null,
      customDesc: record.desc,
      suggestedQuestions:
        suggestedQuestions && suggestedQuestions.length > 0
          ? suggestedQuestions
          : [
              "İçindekiler listesindeki maddeler ne anlama geliyor?",
              "Bu üründe alerjen veya özel dikkat gerektiren madde var mı?",
              "Günlük tüketimde nelere dikkat etmeliyim?",
            ],
    });
    setQueuedQuestion(question);
    setAssistantSheetOpen(true);
  };

  const handleOpenFloatingAssistant = () => {
    if (view === "beverage" && selectedBeverage) {
      setAssistantFocus({
        id: `bev-${selectedBeverage.id}`,
        title: selectedBeverage.name,
        subtitle: selectedBeverage.category,
        product: selectedBeverage,
        suggestedQuestions: selectedBeverage.quickQuestions,
      });
      setQueuedQuestion(null);
      setAssistantSheetOpen(true);
      return;
    }

    if (view === "customDetail" && activeBarcode && customProducts[activeBarcode]) {
      const rec = customProducts[activeBarcode];
      setAssistantFocus({
        id: `custom-${activeBarcode}`,
        title: rec.title,
        subtitle: `Barkod: ${activeBarcode}`,
        product: null,
        customDesc: rec.desc,
        suggestedQuestions: [
          "Bu ürünün içindekilerini sade dille özetler misin?",
          "Özel dikkat veya alerjen uyarısı var mı?",
          "Bilimsel & mevzuat açısından öne çıkan bileşenler hangileri?",
        ],
      });
      setQueuedQuestion(null);
      setAssistantSheetOpen(true);
      return;
    }

    if (view === "dictionary") {
      setAssistantFocus({
        id: "dict-general",
        title: "E Kodları Sözlüğü Asistanı",
        subtitle: "Sade Anlatım · Uzman Modu (TGK / EFSA / ADI)",
        product: null,
        suggestedQuestions: [
          "E951 (Aspartam) neden Kırmızı renk aldı ve ADI değeri nedir?",
          "E202 ile E200 arasında kimyasal olarak ne fark var?",
          "E450 ve E452 neden böbrek hastaları için özel dikkat gerektirir?",
        ],
      });
      setQueuedQuestion(null);
      setAssistantSheetOpen(true);
      return;
    }

    setAssistantFocus({
      id: "general",
      title: "EtiketRehberi Asistanı",
      subtitle: "Etiket, E-kodu ve besin değerleri hakkında sorun",
      product: null,
      suggestedQuestions: [
        "Bir üründe E-kodu olması her zaman zararlı mıdır?",
        "Yeşil, Sarı ve Kırmızı renk kodları neyi ifade ediyor?",
        "Aspartam (E951) için EFSA ADI değeri ve PKU mekanizması nedir?",
      ],
    });
    setQueuedQuestion(null);
    setAssistantSheetOpen(true);
  };

  const handleOnlineLookup = async () => {
    if (!activeBarcode || lookupLoading) return;
    setLookupLoading(true);
    setLookupNotice("");
    setFormError("");

    try {
      const res = await fetch(`/api/barcode/${encodeURIComponent(activeBarcode)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Veritabanı sorgusu başarısız oldu.");
      }
      if (data.found && data.product) {
        setNewTitle(data.product.title || "");
        setNewDesc(data.product.desc || "");
        setLookupNotice(
          "Bilgiler OpenFoodFacts veritabanından getirildi. Kontrol edip kaydedebilirsiniz."
        );
        notify("Ürün bilgileri getirildi", "success");
      } else {
        setLookupNotice(
          "Bu barkod veritabanında bulunamadı. Bilgileri aşağıdan kendiniz ekleyebilirsiniz."
        );
        notify("Veritabanında kayıt bulunamadı", "info");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Online veritabanına ulaşılamadı.";
      setLookupNotice(msg);
      notify(msg, "error");
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSaveNewProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    const desc = newDesc.trim();
    if (!title) {
      setFormError("Lütfen en azından bir ürün adı girin.");
      return;
    }

    const updated: ProductMap = {
      ...customProducts,
      [activeBarcode]: {
        title,
        desc,
        updatedAt: new Date().toISOString(),
      },
    };
    setCustomProducts(updated);
    saveProducts(updated);
    setFormError("");
    setView("customDetail");
    notify("Ürün kaydedildi, analiz açılıyor", "success");
  };

  const handleUpdateCustomProduct = (barcode: string, updatedRecord: ProductRecord) => {
    const updated: ProductMap = {
      ...customProducts,
      [barcode]: updatedRecord,
    };
    setCustomProducts(updated);
    saveProducts(updated);
  };

  const activeCustomProduct = activeBarcode ? customProducts[activeBarcode] : undefined;

  const showBackButton =
    view === "beverage" || view === "customDetail" || view === "add";

  const headerTitle =
    view === "beverage"
      ? "Ürün Etiket Analizi"
      : view === "customDetail"
      ? "Kayıtlı Ürün Analizi"
      : view === "add"
      ? "Yeni Ürün Ekle"
      : view === "dictionary"
      ? "E Kodları Sözlüğü"
      : view === "assistant"
      ? "Asistan"
      : view === "sources"
      ? "Kaynaklar & Rehber"
      : "EtiketRehberi";

  const fullTabAssistantContext: AssistantContext = useMemo(() => {
    if (selectedBeverage) {
      return {
        id: `tab-bev-${selectedBeverage.id}`,
        title: selectedBeverage.name,
        subtitle: selectedBeverage.category,
        product: selectedBeverage,
        suggestedQuestions: selectedBeverage.quickQuestions,
      };
    }
    return {
      id: "tab-general",
      title: "EtiketRehberi Asistanı",
      subtitle: "E-kodları, besin değerleri ve etiket soruları",
      product: null,
      suggestedQuestions: [
        "Bir üründe E-kodu olması her zaman zararlı olduğu anlamına gelir mi?",
        "Fenilketonüri (PKU) uyarısı ne demek?",
        "E202 ile E200 arasında fark var mı?",
        "Neden bazı ürünlerde ambalaj kontrolü öneriliyor?",
      ],
    };
  }, [selectedBeverage]);

  return (
    <div className="min-h-[100dvh] w-full bg-[#DDE2E8] flex items-center justify-center md:p-4">
      <Toast toast={toast} />

      {/* Centered 430px Mobile App Shell */}
      <div className="w-full md:max-w-[430px] h-[100dvh] md:h-[min(92dvh,880px)] bg-[#F2F4F7] md:rounded-[34px] md:border md:border-white/90 md:shadow-[0_24px_64px_-12px_rgba(15,23,42,0.24)] flex flex-col overflow-hidden relative">
        {/* Sticky Native Top App Bar */}
        <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-xl border-b border-slate-200/70 pt-[env(safe-area-inset-top)] shrink-0">
          <div className="h-[50px] px-3 flex items-center justify-between gap-2">
            {/* Left Slot */}
            <div className="w-24 flex items-center justify-start">
              {showBackButton ? (
                <button
                  type="button"
                  onClick={() => setView("home")}
                  className="min-h-[38px] px-2 -ml-1 rounded-full hover:bg-slate-100 active:scale-95 text-teal-700 text-xs font-semibold inline-flex items-center gap-1 transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Ürünler</span>
                </button>
              ) : (
                <div className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center">
                  <ScanBarcode className="w-4 h-4" />
                </div>
              )}
            </div>

            {/* Center Title */}
            <h1 className="text-[15px] font-bold text-slate-900 truncate text-center">
              {headerTitle}
            </h1>

            {/* Right Slot */}
            <div className="w-24 flex items-center justify-end gap-1">
              {view === "home" ? (
                <button
                  type="button"
                  onClick={() => setView("dictionary")}
                  className="min-h-[34px] px-2.5 py-1 rounded-full bg-teal-50 hover:bg-teal-100 active:scale-95 text-teal-800 text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer"
                >
                  E-Kodları
                </button>
              ) : (
                <PWAInstallButton
                  variant="compact"
                  onInstalled={() => notify("Uygulama ana ekrana eklendi", "success")}
                />
              )}
            </div>
          </div>
          <OfflineIndicator />
        </header>

        {/* Scrollable Content Feed */}
        <main className="flex-1 overflow-y-auto no-scrollbar px-4 py-4">
          <AnimatePresence mode="wait">
            {view === "home" && (
              <motion.div
                key="home"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4 pb-20"
              >
                {/* Public-Friendly Intro Card */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 leading-snug">
                      Aldığınız Ürünlerin İçeriğini Tanıyın
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Ürün seçin veya barkod okutun; içindekiler, E-kodları ve besin değerlerini öğrenip asistana sorun.
                    </p>
                  </div>
                </div>

                {/* Camera / Barcode Simulation Scanner Card */}
                <BarcodeScanner
                  onBarcodeDetected={handleBarcodeDetected}
                  onOpenQuickPicker={() => setQuickPickerOpen(true)}
                  onAnalyzeLabelPhoto={(file) => handleAnalyzeLabelPhoto(file)}
                  labelAnalyzing={labelOcrLoading}
                />
                {labelOcrError && view === "home" && (
                  <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl px-3.5 py-2.5 leading-relaxed">
                    {labelOcrError}
                  </p>
                )}

                {/* Search + Category Filter Pills */}
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Ürün, marka, barkod veya E-kodu ara (örn. Albeni, Kefir, E951)..."
                      aria-label="Ürünlerde ara"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-white border border-slate-200/80 shadow-xs rounded-2xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    {CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 active:scale-95 transition-all cursor-pointer ${
                          selectedCategory === cat
                            ? "bg-teal-700 text-white"
                            : "bg-white border border-slate-200/80 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Product Catalog List */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 px-0.5">
                    <span className="font-semibold text-slate-700">
                      Ürün Etiket Rehberi
                    </span>
                    <span className="tabular-nums">{filteredBeverages.length} ürün</span>
                  </div>

                  {filteredBeverages.length === 0 ? (
                    <div className="bg-white rounded-[22px] border border-slate-200/80 p-5 text-center space-y-3">
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {/^\d{5,}$/.test(cleanBarcodeString(searchQuery))
                          ? "Bu barkod kayıtlı listede bulunamadı. Ürün adını yazarak arayabilir veya içindekiler etiketinin fotoğrafını yükleyebilirsiniz."
                          : "Aramanızla eşleşen ürün bulunamadı. Farklı bir ürün adı yazabilir veya içindekiler etiketinin fotoğrafını yükleyebilirsiniz."}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 text-xs font-semibold transition-all cursor-pointer"
                        >
                          Ürün Adıyla Ara
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            document.getElementById("label-ocr-file-upload")?.click()
                          }
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-95 text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ScanText className="w-3.5 h-3.5" />
                          İçindekiler Fotoğrafı Yükle
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredBeverages.map((item) => {
                        const isCheck =
                          item.verificationStatus === "Ambalaj Kontrolü Gerekli";
                        const overall = getBeverageOverallTrafficLight(item);
                        const meta = TRAFFIC_LIGHT_META[overall.level];
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => openBeverageAnalysis(item)}
                            className="w-full bg-white rounded-[20px] border border-slate-200/80 shadow-xs p-3.5 text-left active:scale-[0.98] transition-all flex items-center justify-between gap-3 cursor-pointer hover:border-teal-300"
                          >
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-slate-500">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="truncate">{item.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                                      isCheck ? "text-rose-700" : "text-teal-700"
                                    }`}
                                  >
                                    {isCheck ? (
                                      <AlertTriangle className="w-3 h-3" />
                                    ) : (
                                      <CheckCircle2 className="w-3 h-3" />
                                    )}
                                    {isCheck ? "Ambalaj Kontrolü" : "Doğrulandı"}
                                  </span>
                                </div>
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.bgClass} ${meta.borderClass} ${meta.textClass} shrink-0`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`}
                                    aria-hidden="true"
                                  />
                                  {meta.badgeLabel}
                                </span>
                              </div>

                              <div className="text-sm font-bold text-slate-900 truncate">
                                {item.name}
                              </div>

                              <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 tabular-nums">
                                <span>
                                  {item.nutrition
                                    .slice(0, 2)
                                    .map((n) => `${n.label}: ${n.value}`)
                                    .join(" · ")}
                                </span>
                              </div>

                              {item.eCodes.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  {item.eCodes.slice(0, 5).map((code) => {
                                    const eInfo = E_CODE_DICTIONARY[code];
                                    const eLevel = eInfo?.trafficLight ?? "yellow";
                                    const eMeta = TRAFFIC_LIGHT_META[eLevel];
                                    return (
                                      <span
                                        key={code}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${eMeta.bgClass} ${eMeta.borderClass} ${eMeta.textClass}`}
                                      >
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full ${eMeta.dotClass}`}
                                          aria-hidden="true"
                                        />
                                        {code}
                                      </span>
                                    );
                                  })}
                                  {item.eCodes.length > 5 && (
                                    <span className="text-[10px] text-slate-500 font-medium pl-0.5">
                                      +{item.eCodes.length - 5}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {view === "beverage" && selectedBeverage && (
              <motion.div
                key={`bev-${selectedBeverage.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <BeverageDetailView
                  product={selectedBeverage}
                  scannedBarcode={activeBarcode}
                  onAskAssistant={(q, focusLabel) =>
                    openAssistantForBeverage(selectedBeverage, q, focusLabel)
                  }
                />
              </motion.div>
            )}

            {view === "customDetail" && activeCustomProduct && (
              <motion.div
                key={`custom-${activeBarcode}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <ProductDetailView
                  barcode={activeBarcode}
                  product={activeCustomProduct}
                  onUpdateProduct={handleUpdateCustomProduct}
                  onAskAssistant={(q, focusLabel, suggested) =>
                    openAssistantForCustomProduct(
                      activeBarcode,
                      activeCustomProduct,
                      q,
                      focusLabel,
                      suggested
                    )
                  }
                  onNotify={notify}
                />
              </motion.div>
            )}

            {view === "add" && (
              <motion.div
                key="add"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4 pb-20"
              >
                <div className="bg-white rounded-[22px] border border-slate-200/80 shadow-xs p-4 space-y-4">
                  <div>
                    <span className="text-xs font-mono tabular-nums text-slate-500">
                      Barkod: {activeBarcode}
                    </span>
                    <h2 className="text-base font-bold text-slate-900 mt-0.5">
                      Kayıtlı Barkod Listesinde Eşleşmedi
                    </h2>
                    <p className="text-xs text-slate-700 mt-1 leading-relaxed bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2">
                      Bu barkod kayıtlı listede bulunamadı. Ürün adını yazarak arayabilir veya içindekiler etiketinin fotoğrafını yükleyebilirsiniz.
                    </p>
                  </div>

                  {/* Option A: Search existing products by product name or brand */}
                  <div className="rounded-2xl bg-slate-50/90 border border-slate-200/80 p-3 space-y-2.5">
                    <label
                      htmlFor="fallback-product-search"
                      className="block text-xs font-semibold text-slate-800"
                    >
                      1. Ürün Adı veya Marka ile Ara
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="fallback-product-search"
                        type="text"
                        value={fallbackSearchQuery}
                        onChange={(e) => setFallbackSearchQuery(e.target.value)}
                        placeholder="Örn. Albeni, Coca-Cola, Beypazarı, Eti Burçak..."
                        className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>
                    {fallbackSearchQuery.trim() && (
                      <div className="space-y-1.5 pt-0.5">
                        {fallbackMatchedProducts.length === 0 &&
                        fallbackMatchedCustomProducts.length === 0 ? (
                          <p className="text-[11px] text-slate-500 px-1">
                            &ldquo;{fallbackSearchQuery.trim()}&rdquo; ile eşleşen kayıt bulunamadı; aşağıdaki fotoğraf analiziyle etiketi doğrudan okutabilirsiniz.
                          </p>
                        ) : (
                          <div className="divide-y divide-slate-200/70 rounded-xl bg-white border border-slate-200/80 overflow-hidden">
                            {fallbackMatchedProducts.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => openBeverageAnalysis(item)}
                                className="w-full px-3 py-2.5 hover:bg-teal-50/60 active:scale-[0.99] transition-all flex items-center justify-between gap-2 text-left cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {item.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {item.category}
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-teal-700 shrink-0" />
                              </button>
                            ))}
                            {fallbackMatchedCustomProducts.map(([code, rec]) => (
                              <button
                                key={`cust-${code}`}
                                type="button"
                                onClick={() => {
                                  setActiveBarcode(code);
                                  setSelectedBeverage(null);
                                  setView("customDetail");
                                }}
                                className="w-full px-3 py-2.5 hover:bg-teal-50/60 active:scale-[0.99] transition-all flex items-center justify-between gap-2 text-left cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 truncate">
                                    {rec.title}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    Kayıtlı Ürün · {code}
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-teal-700 shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Option B: Upload İçindekiler photo for direct Gemini OCR analysis */}
                  <div className="rounded-2xl bg-teal-50/70 border border-teal-200/80 p-3 space-y-2.5">
                    <div>
                      <h3 className="text-xs font-semibold text-teal-950">
                        2. &ldquo;İçindekiler&rdquo; Fotoğrafını Yükle (Etiket Analizi)
                      </h3>
                      <p className="text-[11px] text-teal-900/80 mt-0.5 leading-relaxed">
                        Ambalajın içindekiler kısmının fotoğrafını seçin veya çekin; E-kodları ve bileşenler doğrudan okunup analiz edilsin.
                      </p>
                    </div>
                    <input
                      ref={fallbackLabelPhotoRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleAnalyzeLabelPhoto(file, activeBarcode);
                        }
                        if (fallbackLabelPhotoRef.current) {
                          fallbackLabelPhotoRef.current.value = "";
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={labelOcrLoading}
                      onClick={() => fallbackLabelPhotoRef.current?.click()}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-[0.98] disabled:opacity-60 text-white text-xs font-semibold transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {labelOcrLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ScanText className="w-4 h-4" />
                      )}
                      {labelOcrLoading
                        ? "Etiket Fotoğrafı Analiz Ediliyor..."
                        : "İçindekiler Fotoğrafı Yükle ve Analiz Et"}
                    </button>
                    {labelOcrError && (
                      <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 leading-relaxed">
                        {labelOcrError}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleOnlineLookup}
                    disabled={lookupLoading}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl border border-teal-700/30 bg-white hover:bg-slate-50 active:scale-[0.98] text-teal-800 text-xs font-semibold transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Database className="w-4 h-4" />
                    {lookupLoading ? "Veritabanında Aranıyor..." : "Online Veritabanından Getir"}
                  </button>

                  {lookupNotice && (
                    <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-2xl p-3 leading-relaxed">
                      {lookupNotice}
                    </p>
                  )}

                  <form onSubmit={handleSaveNewProduct} className="space-y-3.5 pt-1">
                    <div>
                      <label htmlFor="newTitle" className="block text-xs font-semibold text-slate-700 mb-1">
                        Ürün Adı
                      </label>
                      <input
                        id="newTitle"
                        type="text"
                        maxLength={150}
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="Örn. Meyveli Soda 200ml"
                        className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                    </div>

                    <div>
                      <label htmlFor="newDesc" className="block text-xs font-semibold text-slate-700 mb-1">
                        İçindekiler ve Etiket Notları
                      </label>
                      <textarea
                        id="newDesc"
                        rows={5}
                        maxLength={MAX_DESC_CHARS}
                        value={newDesc}
                        onChange={(e) => setNewDesc(e.target.value)}
                        placeholder="Ambalajdaki içindekiler listesini veya E-kodlarını buraya yazın..."
                        className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-2xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                      />
                      <div className="text-right text-[11px] font-mono tabular-nums text-slate-500 mt-1">
                        {newDesc.length} / {MAX_DESC_CHARS} karakter
                      </div>
                    </div>

                    {formError && (
                      <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                        {formError}
                      </p>
                    )}

                    <button
                      type="submit"
                      className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white text-sm font-semibold transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <PackagePlus className="w-4 h-4" />
                      Kaydet ve Analizi Aç
                    </button>
                  </form>
                </div>
              </motion.div>
            )}

            {view === "dictionary" && (
              <motion.div
                key="dictionary"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                <ECodesDictionaryView onAskAboutECode={openAssistantForECode} />
              </motion.div>
            )}

            {view === "assistant" && (
              <motion.div
                key="assistant"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="h-full"
              >
                <AssistantChatCore
                  context={fullTabAssistantContext}
                  queuedQuestion={null}
                  onQueuedQuestionConsumed={() => {}}
                  onNotify={notify}
                  customProducts={customProducts}
                  fillParent
                />
              </motion.div>
            )}

            {view === "sources" && (
              <motion.div
                key="sources"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4 pb-20"
              >
                <PWAInstallButton
                  variant="card"
                  onInstalled={() => notify("Uygulama ana ekrana eklendi", "success")}
                />

                {/* Core Everyday Reading Principles */}
                <div className="bg-white rounded-[22px] border border-slate-200/80 shadow-xs p-4 space-y-3">
                  <h2 className="text-base font-bold text-slate-900">
                    Etiket Okurken Temel İlkeler
                  </h2>
                  <div className="divide-y divide-slate-100 text-xs text-slate-700 leading-relaxed">
                    <div className="py-2.5 first:pt-0">
                      <strong className="text-slate-900 block mb-0.5">
                        1. E-Kodu Tek Başına Zararlılık Ölçütü Değildir
                      </strong>
                      Katkı maddelerinin değerlendirilmesi; yasal kullanım koşullarına, tüketilen miktara, beslenmenin bütününe (şeker, tuz, lif, doymuş yağ) ve kişisel hassasiyetlere bağlıdır.
                    </div>
                    <div className="py-2.5">
                      <strong className="text-slate-900 block mb-0.5">
                        2. Etiket Doğrulama ve Çeşit Farkları
                      </strong>
                      Aynı markanın sade ve aromalı çeşitleri (ör. Sade Kefir vs. Meyveli Kefir, Sade Maden Suyu vs. Aromalı Maden Suyu) çok farklı şeker ve katkı profiline sahip olabilir.
                    </div>
                    <div className="py-2.5">
                      <strong className="text-slate-900 block mb-0.5">
                        3. Fiziksel Ambalajı Kontrol Etme
                      </strong>
                      Reçete güncellemeleri ve parti değişiklikleri nedeniyle özellikle alerji, PKU veya kronik hastalık yönetiminde satın alınan ürünün fiziksel ambalajını kontrol etmek en güvenli yoldur.
                    </div>
                    <div className="py-2.5 last:pb-0 space-y-1.5">
                      <strong className="text-slate-900 block">
                        4. Yeşil • Sarı • Kırmızı Renk Rehberi
                      </strong>
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        <TrafficLightBadge level="green" label="Yeşil" />
                        <TrafficLightBadge level="yellow" label="Sarı" />
                        <TrafficLightBadge level="red" label="Kırmızı" />
                      </div>
                      <p>
                        Sarı ve Kırmızı etiketler otomatik olarak zararlılık anlamına gelmez; yasal kullanım limitlerini, yüksek ilave şekeri (&gt;8 g/100 mL) veya PKU, sülfit, böbrek/fosfor ve gut gibi özel hassasiyetleri gösterir.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Official Regulatory Sources */}
                <div className="bg-white rounded-[22px] border border-slate-200/80 shadow-xs p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-teal-700 shrink-0" />
                    <h2 className="text-sm font-bold text-slate-900">
                      Resmi Mevzuat ve Kaynaklar
                    </h2>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {REGULATORY_SOURCES.map((src, idx) => (
                      <div key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="text-xs font-semibold text-slate-900">
                          {src.title}
                        </div>
                        <div className="text-[11px] font-medium text-teal-700">
                          {src.issuer}
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {src.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* Native Sticky Bottom Navigation Bar (4 Tabs) */}
        <nav
          aria-label="Alt navigasyon"
          className="sticky bottom-0 z-30 bg-white/95 backdrop-blur-xl border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] shrink-0"
        >
          <div className="grid grid-cols-4 h-[54px] px-1">
            <button
              type="button"
              onClick={() => setView("home")}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl active:scale-95 transition-all cursor-pointer ${
                view === "home" ||
                view === "beverage" ||
                view === "customDetail" ||
                view === "add"
                  ? "text-teal-700"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <ScanBarcode className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight">Okut</span>
            </button>

            <button
              type="button"
              onClick={() => setView("dictionary")}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl active:scale-95 transition-all cursor-pointer ${
                view === "dictionary"
                  ? "text-teal-700"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <BookOpen className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight">Sözlük</span>
            </button>

            <button
              type="button"
              onClick={() => setView("assistant")}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl active:scale-95 transition-all cursor-pointer ${
                view === "assistant"
                  ? "text-teal-700"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <Bot className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight">Asistan</span>
            </button>

            <button
              type="button"
              onClick={() => setView("sources")}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl active:scale-95 transition-all cursor-pointer ${
                view === "sources"
                  ? "text-teal-700"
                  : "text-slate-500 hover:text-slate-700"
              }`}
            >
              <FileText className="w-5 h-5" />
              <span className="text-[10px] font-semibold tracking-tight">Kaynaklar</span>
            </button>
          </div>
        </nav>

        {/* Ubiquitous Bottom-Right Floating Assistant Button */}
        {view !== "assistant" && !assistantSheetOpen && (
          <button
            type="button"
            onClick={handleOpenFloatingAssistant}
            aria-label="Asistana Sor"
            className="absolute right-3.5 bottom-[calc(66px+env(safe-area-inset-bottom))] z-30 min-h-[46px] pl-3.5 pr-4 py-2.5 rounded-full bg-teal-700 hover:bg-teal-800 active:scale-95 text-white text-xs font-semibold shadow-[0_10px_28px_-4px_rgba(15,118,110,0.45)] border border-white/20 inline-flex items-center gap-2 transition-all cursor-pointer select-none"
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span>Asistana Sor</span>
          </button>
        )}
      </div>

      {/* Quick Product Picker / Barcode Simulation Sheet */}
      <BottomSheet
        open={quickPickerOpen}
        onClose={() => setQuickPickerOpen(false)}
        title="Hazır Ürün Seç (Barkod Simülasyonu)"
      >
        <div className="space-y-2.5">
          <p className="text-xs text-slate-600 leading-relaxed">
            Kamera kullanmadan hızlıca denemek için bir içecek seçin; etiket analizi ve asistan anında açılacaktır.
          </p>
          <div className="divide-y divide-slate-100">
            {BEVERAGE_PRODUCTS.map((item) => {
              const overall = getBeverageOverallTrafficLight(item);
              const meta = TRAFFIC_LIGHT_META[overall.level];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openBeverageAnalysis(item)}
                  className="w-full min-h-[54px] py-2.5 px-1 rounded-xl hover:bg-slate-50 active:scale-[0.98] transition-all flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span>{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {item.barcode || "Barkod doğrulanmadı"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${meta.bgClass} ${meta.borderClass} ${meta.textClass}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`}
                          aria-hidden="true"
                        />
                        {meta.badgeLabel}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Slide-Up Zero-Friction AI Assistant Bottom Sheet */}
      <AssistantSheet
        open={assistantSheetOpen}
        onClose={() => setAssistantSheetOpen(false)}
        context={assistantFocus}
        queuedQuestion={queuedQuestion}
        onQueuedQuestionConsumed={() => setQueuedQuestion(null)}
        onNotify={notify}
        customProducts={customProducts}
      />
    </div>
  );
}
