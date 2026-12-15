export interface PreparedLabelImage {
  imageBase64: string;
  mimeType: string;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Görsel okunamadı."));
      }
    };
    reader.onerror = () => reject(new Error("Görsel dosyası açılamadı."));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Görsel işlenemedi."));
    img.src = src;
  });
}

export async function prepareLabelImageForApi(file: File): Promise<PreparedLabelImage> {
  const dataUrl = await readFileAsDataUrl(file);

  try {
    const img = await loadImageElement(dataUrl);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxDim) * scale));
    const height = Math.max(1, Math.round((img.height || maxDim) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    if (ctx) {
      ctx.drawImage(img, 0, 0, width, height);
      const compressedUrl = canvas.toDataURL("image/jpeg", 0.86);
      const commaIdx = compressedUrl.indexOf(",");
      if (commaIdx !== -1) {
        return {
          mimeType: "image/jpeg",
          imageBase64: compressedUrl.slice(commaIdx + 1),
        };
      }
    }
  } catch {
    // Fall back to original file data URL below
  }

  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Geçersiz görsel formatı.");
  }
  const header = dataUrl.slice(0, commaIdx);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch ? mimeMatch[1] : file.type || "image/jpeg";

  return {
    mimeType,
    imageBase64: dataUrl.slice(commaIdx + 1),
  };
}
