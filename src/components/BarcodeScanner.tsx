import React, { useEffect, useRef, useState } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import {
  Camera,
  CameraOff,
  ImageUp,
  Info,
  Keyboard,
  ListChecks,
  Loader2,
  RefreshCw,
  ScanBarcode,
  ScanText,
} from "lucide-react";
import { cleanBarcodeString } from "../data/etiketData";
import { prepareLabelImageForApi } from "../utils/imageLabelHelper";

interface BarcodeScannerProps {
  onBarcodeDetected: (code: string) => void;
  onOpenQuickPicker: () => void;
  onAnalyzeLabelPhoto?: (file: File) => void;
  labelAnalyzing?: boolean;
}

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

const RETAIL_BARCODE_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.ITF,
  Html5QrcodeSupportedFormats.QR_CODE,
];

function createConfiguredScanner(elementId: string): Html5Qrcode {
  return new Html5Qrcode(elementId, {
    formatsToSupport: RETAIL_BARCODE_FORMATS,
    experimentalFeatures: {
      useBarCodeDetectorIfSupported: true,
    },
    verbose: false,
  });
}

async function createHighContrastBarcodeFile(file: File): Promise<File | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
          return;
        }
        ctx.filter = "grayscale(100%) contrast(175%) brightness(105%)";
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob) {
              resolve(null);
              return;
            }
            resolve(
              new File([blob], "enhanced-barcode.png", { type: "image/png" })
            );
          },
          "image/png",
          0.95
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

async function tryNativeBarcodeDetector(file: File): Promise<string> {
  const DetectorCtor = (
    window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
    }
  ).BarcodeDetector;
  if (!DetectorCtor) return "";
  try {
    const bitmap = await createImageBitmap(file);
    const detector = new DetectorCtor({
      formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"],
    });
    const results = await detector.detect(bitmap);
    bitmap.close();
    const raw = results.find((r) => r.rawValue)?.rawValue || "";
    return cleanBarcodeString(raw);
  } catch {
    return "";
  }
}

export function BarcodeScanner({
  onBarcodeDetected,
  onOpenQuickPicker,
  onAnalyzeLabelPhoto,
  labelAnalyzing = false,
}: BarcodeScannerProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const labelPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const hasDetectedRef = useRef(false);

  const [cameraState, setCameraState] = useState<
    "idle" | "starting" | "active" | "error" | "paused"
  >("idle");
  const [cameraError, setCameraError] = useState<string>("");
  const [manualCode, setManualCode] = useState<string>("");
  const [photoDecoding, setPhotoDecoding] = useState<boolean>(false);
  const [barcodeEditNotice, setBarcodeEditNotice] = useState<string>("");

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
      } catch {
        // Ignore stop errors when already stopped
      }
    }
  };

  const decodeImageFileAndRoute = async (file: File) => {
    setBarcodeEditNotice("");
    setPhotoDecoding(true);

    try {
      await stopScanner();
      if (!scannerRef.current) {
        scannerRef.current = createConfiguredScanner("qr-reader-container");
      }

      let decoded = "";

      // 1. Direct Html5Qrcode bar decode
      try {
        const raw = await scannerRef.current.scanFile(file, false);
        decoded = cleanBarcodeString(raw);
      } catch {
        // Continue to enhanced pass
      }

      // 2. Native BarcodeDetector if available
      if (!decoded) {
        decoded = await tryNativeBarcodeDetector(file);
      }

      // 3. High-contrast canvas retry for slightly blurry / low-contrast photos
      if (!decoded) {
        const enhanced = await createHighContrastBarcodeFile(file);
        if (enhanced) {
          try {
            const raw = await scannerRef.current.scanFile(enhanced, false);
            decoded = cleanBarcodeString(raw);
          } catch {
            decoded = await tryNativeBarcodeDetector(enhanced);
          }
        }
      }

      if (decoded && decoded.length >= 8) {
        setManualCode(decoded);
        onBarcodeDetected(decoded);
        return;
      }

      // 4. Blurry or partial bar decode: try reading printed digits below the barcode via Vision OCR
      let ocrDigits = decoded;
      let isBlurryRead = true;
      if (typeof navigator === "undefined" || navigator.onLine) {
        try {
          const prepared = await prepareLabelImageForApi(file);
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 9000);
          const res = await fetch("/api/ai/read-barcode-digits", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              imageBase64: prepared.imageBase64,
              mimeType: prepared.mimeType,
            }),
          });
          window.clearTimeout(timer);
          if (res.ok) {
            const data = (await res.json()) as {
              digits?: string;
              isBlurry?: boolean;
            };
            const cleanOcr = cleanBarcodeString(data.digits || "");
            if (cleanOcr.length > ocrDigits.length) {
              ocrDigits = cleanOcr;
            }
            isBlurryRead = Boolean(data.isBlurry);
          }
        } catch {
          // Proceed directly to editable box
        }
      }

      if (ocrDigits && ocrDigits.length >= 8 && !isBlurryRead) {
        setManualCode(ocrDigits);
        onBarcodeDetected(ocrDigits);
        return;
      }

      // Present clear editable text input box + "Ara" button for blurry/incomplete reads
      if (ocrDigits) {
        setManualCode(ocrDigits);
        setBarcodeEditNotice(
          "Barkod görseli bulanık veya eksik okunmuş olabilir. Okunan rakamları yukarıdaki kutudan kontrol edip düzelterek \"Ara\" butonuna basabilirsiniz."
        );
      } else {
        setBarcodeEditNotice(
          "Görseldeki barkod bulanık olduğu için otomatik okunamadı. Ambalajdaki rakamları yukarıdaki kutuya yazıp \"Ara\" butonuna basabilir ya da doğrudan \"İçindekiler Fotoğrafı\" yükleyebilirsiniz."
        );
      }
      window.setTimeout(() => {
        manualInputRef.current?.focus();
      }, 60);
    } finally {
      setPhotoDecoding(false);
    }
  };

  const startScanner = async () => {
    hasDetectedRef.current = false;
    setCameraState("starting");
    setCameraError("");
    setBarcodeEditNotice("");

    await stopScanner();

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraState("error");
      setCameraError(
        "Bu tarayıcıda canlı kamera erişimi desteklenmiyor. Fotoğraf yükleyebilir veya hazır ürün seçiciyi kullanabilirsiniz."
      );
      return;
    }

    try {
      if (!scannerRef.current) {
        scannerRef.current = createConfiguredScanner("qr-reader-container");
      }

      const scanConfig = {
        fps: 15,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
          width: Math.min(290, Math.max(180, Math.round(viewfinderWidth * 0.86))),
          height: Math.min(130, Math.max(85, Math.round(viewfinderHeight * 0.52))),
        }),
        disableFlip: false,
      };

      const onDecoded = async (decodedText: string) => {
        const cleaned = cleanBarcodeString(decodedText);
        if (!cleaned || hasDetectedRef.current) return;
        hasDetectedRef.current = true;
        await stopScanner();
        setCameraState("paused");
        setManualCode(cleaned);
        onBarcodeDetected(cleaned);
      };

      try {
        await scannerRef.current.start(
          {
            facingMode: "environment",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          } as MediaTrackConstraints,
          scanConfig,
          onDecoded,
          () => {}
        );
      } catch {
        await scannerRef.current.start(
          { facingMode: "environment" },
          scanConfig,
          onDecoded,
          () => {}
        );
      }

      setCameraState("active");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCameraState("error");
      setCameraError(
        msg.toLowerCase().includes("permission") ||
          msg.toLowerCase().includes("notallowed")
          ? "Kamera izni verilmedi. Fotoğraf yükleyebilir veya hazır ürün seçiciyle anında deneyebilirsiniz."
          : "Kamera şu anda kullanılamıyor. Fotoğraf yükleyebilir, barkod yazabilir veya hazır ürün seçiciyi kullanabilirsiniz."
      );
    }
  };

  const handleCaptureCameraFrame = async () => {
    const videoEl = document.querySelector(
      "#qr-reader-container video"
    ) as HTMLVideoElement | null;
    if (!videoEl || videoEl.readyState < 2) return;

    const w = videoEl.videoWidth || 1280;
    const h = videoEl.videoHeight || 720;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(videoEl, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92)
    );
    if (!blob) return;

    const frameFile = new File([blob], "camera-barcode-frame.jpg", {
      type: "image/jpeg",
    });
    setCameraState("paused");
    await decodeImageFileAndRoute(frameFile);
  };

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, []);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = cleanBarcodeString(manualCode);
    if (!cleaned) return;
    setManualCode(cleaned);
    setBarcodeEditNotice("");
    await stopScanner();
    onBarcodeDetected(cleaned);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await decodeImageFileAndRoute(file);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleLabelPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAnalyzeLabelPhoto) return;
    setBarcodeEditNotice("");
    try {
      await stopScanner();
      onAnalyzeLabelPhoto(file);
    } finally {
      if (labelPhotoInputRef.current) {
        labelPhotoInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="bg-white rounded-[22px] border border-slate-200/80 shadow-xs p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Ürün Okut (Kamera / Barkod)
          </h2>
          <p className="text-[11px] text-slate-500">
            Canlı kamera (EAN-8 / EAN-13 / UPC), fotoğraf veya manuel giriş
          </p>
        </div>

        {cameraState === "active" && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={photoDecoding}
              onClick={handleCaptureCameraFrame}
              className="min-h-[34px] px-3 py-1 rounded-full bg-teal-600 hover:bg-teal-700 active:scale-95 text-xs font-semibold text-white transition-all inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <ScanBarcode className="w-3.5 h-3.5" />
              Kareyi Tara
            </button>
            <button
              type="button"
              onClick={async () => {
                await stopScanner();
                setCameraState("paused");
              }}
              className="min-h-[34px] px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 active:scale-95 text-xs font-medium text-slate-700 transition-all inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" />
              Durdur
            </button>
          </div>
        )}
      </div>

      {/* Camera Viewfinder */}
      <div className="relative rounded-[18px] overflow-hidden bg-slate-900 min-h-[168px] flex items-center justify-center">
        <div id="qr-reader-container" className="w-full" />

        {cameraState === "idle" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-100 p-4 text-center space-y-2.5">
            <Camera className="w-7 h-7 text-teal-300" />
            <p className="text-xs text-slate-300 max-w-[260px] leading-relaxed">
              Kamerayı başlatarak barkod okutabilir veya alttaki seçeneklerle hemen ürün seçebilirsiniz.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={startScanner}
                className="min-h-[40px] px-4 py-2 rounded-2xl bg-teal-600 hover:bg-teal-500 active:scale-95 text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                Kamerayı Aç
              </button>
              <button
                type="button"
                onClick={onOpenQuickPicker}
                className="min-h-[40px] px-4 py-2 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-95 text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ListChecks className="w-3.5 h-3.5" />
                Hazır Ürün Seçici
              </button>
            </div>
          </div>
        )}

        {cameraState === "starting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-slate-200 p-4 text-center">
            <Camera className="w-6 h-6 text-teal-400 mb-2" />
            <p className="text-xs font-medium">Kamera açılıyor...</p>
          </div>
        )}

        {cameraState === "paused" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 text-slate-200 p-4 text-center space-y-2.5">
            <p className="text-xs text-slate-300">Kamera duraklatıldı</p>
            <button
              type="button"
              onClick={startScanner}
              className="min-h-[40px] px-4 py-2 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-95 text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Kamerayı Başlat
            </button>
          </div>
        )}

        {cameraState === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-100 p-4 text-center space-y-2.5">
            <CameraOff className="w-6 h-6 text-amber-400" />
            <p className="text-[11px] text-slate-300 leading-relaxed max-w-[270px]">
              {cameraError}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={startScanner}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-white text-xs font-medium transition-all inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tekrar Dene
              </button>
              <button
                type="button"
                onClick={onOpenQuickPicker}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 active:scale-95 text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ListChecks className="w-3.5 h-3.5" />
                Hazır Ürün Seç
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Manual / Editable Barcode Input */}
      <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
        <div className="relative flex-1">
          <Keyboard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={manualInputRef}
            type="text"
            inputMode="numeric"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              const cleaned = cleanBarcodeString(pasted);
              if (cleaned) {
                e.preventDefault();
                setManualCode(cleaned);
                setBarcodeEditNotice("");
              }
            }}
            placeholder="Barkod numarası yazın veya yapıştırın..."
            aria-label="Barkod numarası"
            className={`w-full min-h-[42px] pl-9 pr-3 py-2 text-xs sm:text-sm font-mono bg-slate-50 border rounded-2xl text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 focus:bg-white transition-colors ${
              barcodeEditNotice ? "border-amber-400 bg-amber-50/40" : "border-slate-200"
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={!cleanBarcodeString(manualCode)}
          className="min-h-[42px] px-4 py-2 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-95 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
        >
          <ScanBarcode className="w-4 h-4" />
          Ara
        </button>
      </form>

      {/* Photo Upload, Label OCR & Quick Simulation Row */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileUpload}
          className="hidden"
          id="barcode-file-upload"
        />
        <input
          ref={labelPhotoInputRef}
          type="file"
          accept="image/*"
          onChange={handleLabelPhotoUpload}
          className="hidden"
          id="label-ocr-file-upload"
        />

        <button
          type="button"
          disabled={photoDecoding}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 active:scale-95 disabled:opacity-60 text-slate-700 text-xs font-medium transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          {photoDecoding ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
          ) : (
            <ImageUp className="w-3.5 h-3.5 text-slate-600" />
          )}
          {photoDecoding ? "Barkod Okunuyor..." : "Barkod Fotoğrafı"}
        </button>

        {onAnalyzeLabelPhoto && (
          <button
            type="button"
            disabled={labelAnalyzing}
            onClick={() => labelPhotoInputRef.current?.click()}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-95 disabled:opacity-60 text-white text-xs font-semibold transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            {labelAnalyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ScanText className="w-3.5 h-3.5" />
            )}
            {labelAnalyzing ? "Etiket Okunuyor..." : "İçindekiler Fotoğrafı"}
          </button>
        )}

        <button
          type="button"
          onClick={onOpenQuickPicker}
          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 active:scale-95 text-teal-800 text-xs font-semibold transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ml-auto"
        >
          <ListChecks className="w-3.5 h-3.5" />
          Hazır Ürün Seçici
        </button>
      </div>

      {barcodeEditNotice && (
        <div className="text-xs text-amber-950 bg-amber-50/90 border border-amber-200 rounded-xl px-3 py-2.5 flex items-start gap-2 leading-relaxed">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>{barcodeEditNotice}</span>
        </div>
      )}
    </div>
  );
}
