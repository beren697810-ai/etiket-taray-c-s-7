import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Copy,
  Database,
  FlaskConical,
  Info,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  User,
} from "lucide-react";
import { BeverageProduct } from "../data/etiketData";
import {
  AssistantMode,
  ChatMessage,
  ProductMap,
  ResolvedAssistantMode,
} from "../types";
import { resolveAssistantMode } from "../utils/assistantMode";
import {
  buildLocalAssistantReply,
  buildLocalInstantOverview,
} from "../utils/localAssistantFallback";

export interface AssistantContext {
  id: string;
  title: string;
  subtitle?: string;
  product?: BeverageProduct | null;
  customDesc?: string;
  suggestedQuestions: string[];
}

interface AssistantChatCoreProps {
  context: AssistantContext;
  queuedQuestion: string | null;
  onQueuedQuestionConsumed: () => void;
  onNotify?: (text: string, tone?: "success" | "error" | "info") => void;
  fillParent?: boolean;
  customProducts?: ProductMap;
}

const MODE_OPTIONS: Array<{
  id: AssistantMode;
  label: string;
  title: string;
}> = [
  { id: "auto", label: "Otomatik", title: "Otomatik (Akıllı Algılama)" },
  { id: "simple", label: "Sade Anlatım", title: "Günlük Sade Anlatım" },
  { id: "expert", label: "Uzman Modu", title: "Bilimsel & Mevzuat Detayı" },
];

const CHAT_TIMEOUT_MS = 20000;
const AUTO_RETRY_SECONDS = 4;

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|_[^_]+_)/g);
    return (
      <React.Fragment key={lineIdx}>
        {parts.map((part, partIdx) => {
          if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
            return (
              <strong key={partIdx} className="font-semibold text-slate-900">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
            return (
              <em key={partIdx} className="italic text-slate-500">
                {part.slice(1, -1)}
              </em>
            );
          }
          return <React.Fragment key={partIdx}>{part}</React.Fragment>;
        })}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export function AssistantChatCore({
  context,
  queuedQuestion,
  onQueuedQuestionConsumed,
  onNotify,
  fillParent = false,
  customProducts,
}: AssistantChatCoreProps) {
  const [mode, setMode] = useState<AssistantMode>("auto");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const retryIntervalRef = useRef<number | null>(null);

  const clearPendingNetworkAndTimers = () => {
    if (retryIntervalRef.current !== null) {
      window.clearInterval(retryIntervalRef.current);
      retryIntervalRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    clearPendingNetworkAndTimers();
    setMessages([]);
    setInput("");
    setIsStreaming(false);
    return () => {
      clearPendingNetworkAndTimers();
    };
  }, [context.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const copyMessage = async (msg: ChatMessage) => {
    const combined = [msg.localSummary, msg.text].filter(Boolean).join("\n\n");
    try {
      await navigator.clipboard.writeText(combined);
      onNotify?.("Yanıt panoya kopyalandı", "success");
    } catch {
      onNotify?.("Kopyalama desteklenmiyor", "error");
    }
  };

  const executeChatRequest = async (params: {
    question: string;
    modelMsgId: string;
    activeRequestedMode: AssistantMode;
    initialResolved: ResolvedAssistantMode;
    historyForApi: Array<{ role: "user" | "model"; text: string }>;
    localSummaryText: string;
    hasLocalMatch: boolean;
    attempt: number;
  }) => {
    const {
      question,
      modelMsgId,
      activeRequestedMode,
      historyForApi,
      localSummaryText,
      hasLocalMatch,
      attempt,
    } = params;
    let resolved = params.initialResolved;

    clearPendingNetworkAndTimers();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    let didClientTimeout = false;
    const timeoutId = window.setTimeout(() => {
      didClientTimeout = true;
      controller.abort();
    }, CHAT_TIMEOUT_MS);

    setIsStreaming(true);

    try {
      const p = context.product;
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          barcode: p?.barcode || context.id,
          title: p?.name || context.title,
          desc: p
            ? [
                p.ingredients.join(", "),
                p.precautions.length > 0 ? `Notlar: ${p.precautions.join(" ")}` : "",
                p.packVariants && p.packVariants.length > 0
                  ? `Ambalaj & Barkodlar: ${p.packVariants
                      .map(
                        (v) =>
                          `${v.volume} (${
                            v.barcodes.length > 0
                              ? v.barcodes.join(" / ")
                              : "Bu listede barkodu bulunmuyor / Doğrulanmadı"
                          })`
                      )
                      .join(", ")}`
                  : "",
                p.verificationBreakdown
                  ? `Doğrulama Ayrımı — Doğrulanmış: ${p.verificationBreakdown.verified} | Çeşide Bağlı: ${p.verificationBreakdown.variantDependent} | Doğrulanmamış Olası: ${p.verificationBreakdown.unverifiedPossible}`
                  : "",
                p.nutritionalBenefits
                  ? `Besinsel Faydaları: ${p.nutritionalBenefits}`
                  : "",
                p.additionalNotes && p.additionalNotes.length > 0
                  ? `Ek Doğrulama & Formül Notları: ${p.additionalNotes.join(" ")}`
                  : "",
              ]
                .filter(Boolean)
                .join(". ")
            : context.customDesc || context.subtitle || localSummaryText || "",
          verificationStatus: p?.verificationStatus,
          nutritionSummary: p
            ? `${p.servingLabel}: ${p.nutrition.map((n) => `${n.label} ${n.value}`).join(", ")}`
            : undefined,
          allergens: p ? p.allergens.join(", ") : undefined,
          eCodes: p
            ? [...p.eCodes, ...(p.additionalECodes || [])].join(", ")
            : undefined,
          mode: activeRequestedMode,
          history: historyForApi,
          message: question,
        }),
      });

      window.clearTimeout(timeoutId);

      if (!response.ok) {
        let serverError = `HTTP ${response.status} sunucu yanıt hatası`;
        let retryable = response.status >= 500 || response.status === 429;
        try {
          const errJson = (await response.json()) as {
            error?: string;
            retryable?: boolean;
          };
          if (errJson.error) serverError = errJson.error;
          if (typeof errJson.retryable === "boolean") retryable = errJson.retryable;
        } catch {
          // Ignore non-JSON body
        }
        throw Object.assign(new Error(serverError), { retryable });
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw Object.assign(new Error("Yanıt akışı başlatılamadı."), {
          retryable: true,
        });
      }

      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const event of events) {
          const line = event.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const payloadStr = line.slice(6);
          try {
            const payload = JSON.parse(payloadStr) as {
              text?: string;
              error?: string;
              retryable?: boolean;
              done?: boolean;
              resolvedMode?: ResolvedAssistantMode;
            };
            if (payload.error) {
              throw Object.assign(new Error(payload.error), {
                retryable: payload.retryable ?? true,
              });
            }
            if (payload.resolvedMode) {
              resolved = payload.resolvedMode;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === modelMsgId ? { ...m, resolvedMode: resolved } : m
                )
              );
            }
            if (payload.text) {
              accumulated += payload.text;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === modelMsgId
                    ? {
                        ...m,
                        text: accumulated,
                        resolvedMode: resolved,
                        technicalNote: undefined,
                        isRetryPending: false,
                        retryCountdown: undefined,
                        isError: false,
                      }
                    : m
                )
              );
            }
          } catch (parseErr) {
            if (
              parseErr instanceof Error &&
              parseErr.message !== "Unexpected end of JSON input"
            ) {
              throw parseErr;
            }
          }
        }
      }

      if (!accumulated.trim()) {
        throw Object.assign(
          new Error("Bağlantı gecikmesi: Yapay zeka akışı boş döndü."),
          { retryable: true }
        );
      }
    } catch (err) {
      window.clearTimeout(timeoutId);

      // Ignore user-initiated cancellation when clearing/switching context
      if (
        err instanceof DOMException &&
        err.name === "AbortError" &&
        !didClientTimeout
      ) {
        return;
      }

      const rawErrMsg = didClientTimeout
        ? `Bağlantı zaman aşımı: Yapay zeka servisi ${Math.round(
            CHAT_TIMEOUT_MS / 1000
          )} saniye içinde yanıt vermedi.`
        : typeof navigator !== "undefined" && !navigator.onLine
        ? "İnternet bağlantısı çevrimdışı görünüyor."
        : err instanceof Error
        ? err.message
        : "Beklenmeyen bağlantı gecikmesi oluştu.";

      const isRetryable =
        didClientTimeout ||
        (typeof err === "object" &&
        err !== null &&
        "retryable" in err
          ? Boolean((err as { retryable?: boolean }).retryable)
          : true);

      const fallbackBody = hasLocalMatch
        ? localSummaryText
        : buildLocalAssistantReply(
            question,
            context.product,
            context.title,
            context.customDesc,
            resolved,
            customProducts
          );

      const canAutoRetry = isRetryable && attempt < 1;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === modelMsgId
            ? {
                ...m,
                // Keep local answer visible directly as the main message text and clear duplicate localSummary
                localSummary: undefined,
                text: fallbackBody,
                technicalNote: rawErrMsg,
                isRetryPending: canAutoRetry,
                retryCountdown: canAutoRetry ? AUTO_RETRY_SECONDS : undefined,
                isError: false,
                resolvedMode: resolved,
              }
            : m
        )
      );

      if (canAutoRetry) {
        let remaining = AUTO_RETRY_SECONDS;
        retryIntervalRef.current = window.setInterval(() => {
          remaining -= 1;
          if (remaining > 0) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === modelMsgId
                  ? { ...m, retryCountdown: remaining }
                  : m
              )
            );
          } else {
            if (retryIntervalRef.current !== null) {
              window.clearInterval(retryIntervalRef.current);
              retryIntervalRef.current = null;
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === modelMsgId
                  ? {
                      ...m,
                      isRetryPending: false,
                      retryCountdown: undefined,
                      localSummary: hasLocalMatch ? localSummaryText : undefined,
                      text: "",
                    }
                  : m
              )
            );
            executeChatRequest({
              ...params,
              attempt: attempt + 1,
            });
          }
        }, 1000);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const sendMessage = async (
    rawText: string,
    overrideMode?: AssistantMode
  ) => {
    const question = rawText.trim();
    if (!question || isStreaming) return;

    const activeRequestedMode = overrideMode ?? mode;
    const resolved: ResolvedAssistantMode = resolveAssistantMode(
      activeRequestedMode,
      question
    );

    // 1. Query local knowledge base immediately (product name, barcode, E-codes, allergens)
    const instantLocal = buildLocalInstantOverview(
      question,
      context.product,
      context.title,
      context.customDesc,
      resolved,
      customProducts
    );

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: question,
    };
    const modelMsgId = `m-${Date.now() + 1}`;
    const placeholderModelMsg: ChatMessage = {
      id: modelMsgId,
      role: "model",
      text: "",
      localSummary: instantLocal.matched ? instantLocal.text : undefined,
      resolvedMode: resolved,
      requestedMode: activeRequestedMode,
      sourceQuestion: question,
    };

    const historyForApi = messages
      .filter((m) => !m.isError && m.text.trim().length > 0)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg, placeholderModelMsg]);
    setInput("");

    await executeChatRequest({
      question,
      modelMsgId,
      activeRequestedMode,
      initialResolved: resolved,
      historyForApi,
      localSummaryText: instantLocal.text,
      hasLocalMatch: instantLocal.matched,
      attempt: 0,
    });
  };

  const handleManualRetry = (msg: ChatMessage) => {
    if (isStreaming || !msg.sourceQuestion) return;
    const resolved = msg.resolvedMode || resolveAssistantMode(mode, msg.sourceQuestion);
    const instantLocal = buildLocalInstantOverview(
      msg.sourceQuestion,
      context.product,
      context.title,
      context.customDesc,
      resolved,
      customProducts
    );
    const historyForApi = messages
      .filter((m) => m.id !== msg.id && !m.isError && m.text.trim().length > 0)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) =>
      prev.map((m) =>
        m.id === msg.id
          ? {
              ...m,
              localSummary: instantLocal.matched ? instantLocal.text : undefined,
              text: "",
              technicalNote: undefined,
              isRetryPending: false,
              retryCountdown: undefined,
            }
          : m
      )
    );

    executeChatRequest({
      question: msg.sourceQuestion,
      modelMsgId: msg.id,
      activeRequestedMode: msg.requestedMode || mode,
      initialResolved: resolved,
      historyForApi,
      localSummaryText: instantLocal.text,
      hasLocalMatch: instantLocal.matched,
      attempt: 1,
    });
  };

  const handleTransformMessage = (msg: ChatMessage) => {
    if (isStreaming) return;
    const topic = msg.sourceQuestion || context.title;
    if (msg.resolvedMode === "simple") {
      sendMessage(
        `Az önceki konuyu ("${topic}") Uzman Modu ile bilimsel, biyokimyasal mekanizma, ADI değeri ve TGK / EFSA / JECFA mevzuat detaylarıyla açıkla.`,
        "expert"
      );
    } else {
      sendMessage(
        `Az önceki teknik açıklamayı ("${topic}") günlük dille herkesin anlayacağı şekilde Sade Anlatım ile özetle.`,
        "simple"
      );
    }
  };

  useEffect(() => {
    if (queuedQuestion && !isStreaming) {
      const q = queuedQuestion;
      onQueuedQuestionConsumed();
      sendMessage(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedQuestion]);

  return (
    <div
      className={`flex flex-col bg-white overflow-hidden ${
        fillParent
          ? "flex-1 min-h-0 h-full"
          : "h-full min-h-[500px] rounded-[22px] border border-slate-200/80 shadow-xs"
      }`}
    >
      {/* Context & Dual-Mode Segmented Pill Header */}
      <div className="px-4 py-2.5 border-b border-slate-100 space-y-2.5 shrink-0 bg-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                {context.title}
              </h3>
              {context.subtitle && (
                <p className="text-[11px] text-slate-500 truncate">{context.subtitle}</p>
              )}
            </div>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearPendingNetworkAndTimers();
                setIsStreaming(false);
                setMessages([]);
              }}
              className="min-h-[32px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 text-[11px] font-medium text-slate-600 transition-all inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Temizle
            </button>
          )}
        </div>

        {/* Segmented Mode Toggle: Sade Anlatım / Uzman Modu / Otomatik */}
        <div
          role="group"
          aria-label="Yanıt Modu Seçimi"
          className="grid grid-cols-3 gap-1 p-1 rounded-full bg-slate-100 border border-slate-200/70"
        >
          {MODE_OPTIONS.map((opt) => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.title}
                onClick={() => setMode(opt.id)}
                className={`min-h-[32px] px-2 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer truncate ${
                  active
                    ? "bg-white text-teal-800 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Chat Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 py-3 space-y-3.5">
        {messages.length === 0 ? (
          <div className="space-y-3">
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {mode === "expert"
                ? "Uzman Modu aktif: Ürün adı, barkod veya E-kodu yazdığınızda yerel veri tabanından anında özet çıkarır ve bilimsel mevzuat detaylarıyla yanıtlarım."
                : mode === "simple"
                ? "Sade Anlatım aktif: Ürün adı, barkod veya E-kodu sorduğunuzda anında içerik özetini gösterir, günlük dille açıklarım."
                : "Otomatik (Akıllı Algılama) aktif: Önce yerel veri tabanından ürün, E-kodu ve alerjen bilgisini anında getirir, ardından canlı analizle detaylandırırım."}
            </p>
            <div className="space-y-2">
              {context.suggestedQuestions.slice(0, 3).map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendMessage(q)}
                  className="w-full min-h-[42px] text-left px-3.5 py-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 hover:bg-teal-50/70 hover:border-teal-300 active:scale-[0.98] text-xs font-medium text-slate-800 transition-all cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              const isExpert = msg.resolvedMode === "expert";
              return (
                <div
                  key={msg.id}
                  className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  {msg.role === "model" && (
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isExpert
                          ? "bg-indigo-50 text-indigo-700"
                          : "bg-teal-50 text-teal-700"
                      }`}
                    >
                      {isExpert ? (
                        <FlaskConical className="w-3.5 h-3.5" />
                      ) : (
                        <Bot className="w-3.5 h-3.5" />
                      )}
                    </div>
                  )}

                  <div className="max-w-[87%] space-y-1.5">
                    {msg.role === "model" && msg.resolvedMode && (
                      <div className="flex items-center gap-1.5 px-0.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            isExpert
                              ? "bg-indigo-50 text-indigo-800 border border-indigo-200/80"
                              : "bg-teal-50 text-teal-800 border border-teal-200/80"
                          }`}
                        >
                          {msg.requestedMode === "auto" && (
                            <Sparkles className="w-2.5 h-2.5" />
                          )}
                          {isExpert ? "Uzman Modu" : "Sade Anlatım"}
                        </span>
                      </div>
                    )}

                    <div
                      className={`rounded-[18px] px-3.5 py-2.5 text-[13px] leading-relaxed space-y-2.5 ${
                        msg.role === "user"
                          ? "bg-teal-700 text-white rounded-br-md"
                          : "bg-slate-100/90 text-slate-800 rounded-bl-md"
                      }`}
                    >
                      {/* Instant Local Database Summary (shown at 0ms when product/barcode/E-code matches) */}
                      {msg.localSummary && (
                        <div className="rounded-xl bg-white border border-teal-200/80 p-2.5 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-teal-800">
                            <Database className="w-3 h-3 shrink-0" />
                            Yerel Veri Tabanından Anlık Bilgi
                          </div>
                          <div className="text-[12.5px] text-slate-800 break-words select-text leading-relaxed">
                            {renderFormattedText(msg.localSummary)}
                          </div>
                        </div>
                      )}

                      {msg.text ? (
                        <div className="break-words select-text">
                          {renderFormattedText(msg.text)}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-500 text-xs">
                          <RefreshCw className="w-3 h-3 animate-spin" />
                          {msg.localSummary
                            ? "Canlı yapay zeka detayı ekleniyor..."
                            : "Yanıt hazırlanıyor..."}
                        </span>
                      )}

                      {/* Concise Technical Note & Auto-Retry Banner when fallback is active */}
                      {msg.technicalNote && (
                        <div className="rounded-xl bg-amber-50/90 border border-amber-200/90 px-2.5 py-2 text-[11px] text-amber-950 space-y-1">
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <Info className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                            <span>
                              <strong>Teknik Not:</strong> {msg.technicalNote} Yerel veri tabanındaki kayıtlı ürün ve E-kodu bilgileri gösterilmektedir.
                            </span>
                          </div>
                          {msg.isRetryPending && typeof msg.retryCountdown === "number" && (
                            <div className="text-[10.5px] font-medium text-amber-800 pl-5">
                              {msg.retryCountdown} saniye içinde otomatik tekrar deneniyor...
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {msg.role === "model" && msg.text && !isStreaming && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {msg.technicalNote && msg.sourceQuestion && (
                          <button
                            type="button"
                            onClick={() => handleManualRetry(msg)}
                            className="min-h-[30px] px-2.5 py-1 rounded-full bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-[11px] font-semibold inline-flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Şimdi Tekrar Dene
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleTransformMessage(msg)}
                          className={`min-h-[30px] px-2.5 py-1 rounded-full text-[11px] font-semibold active:scale-95 transition-all inline-flex items-center gap-1 cursor-pointer border ${
                            isExpert
                              ? "bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100"
                              : "bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100"
                          }`}
                        >
                          {isExpert ? (
                            <>
                              <MessageCircle className="w-3 h-3" />
                              Günlük Dille Sadeleştir
                            </>
                          ) : (
                            <>
                              <FlaskConical className="w-3 h-3" />
                              Bilimsel &amp; Mevzuat Detayını Göster
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => copyMessage(msg)}
                          className="min-h-[30px] inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-600 px-1.5 py-0.5 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Kopyala
                        </button>
                      </div>
                    )}
                  </div>

                  {msg.role === "user" && (
                    <div className="w-7 h-7 rounded-xl bg-slate-200/80 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-3.5 h-3.5" />
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Contextual Quick-Question Chips (2-3 relevant suggestions) */}
      {messages.length > 0 && context.suggestedQuestions.length > 0 && !isStreaming && (
        <div className="px-3 py-2 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 bg-slate-50/50">
          {context.suggestedQuestions.slice(0, 3).map((q, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => sendMessage(q)}
              className="min-h-[32px] px-3 py-1 rounded-full bg-white border border-slate-200 hover:border-teal-300 hover:bg-teal-50/70 active:scale-95 text-[11px] text-slate-700 font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="p-3 border-t border-slate-100 flex items-center gap-2 shrink-0 bg-white"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isStreaming}
          placeholder={
            mode === "expert"
              ? "Ürün adı, barkod, ADI, EFSA veya E-kodu sorun..."
              : "Ürün adı, barkod veya merak ettiğiniz soruyu yazın..."
          }
          aria-label="Asistana soru sor"
          className="flex-1 min-h-[42px] px-3.5 py-2 text-sm bg-slate-100/80 border border-transparent rounded-2xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 transition-all"
        />
        <button
          type="submit"
          disabled={isStreaming || !input.trim()}
          aria-label="Gönder"
          className="min-h-[42px] min-w-[42px] rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center transition-all shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
