/**
 * 背景图片处理：读取本地图片，压缩为适合随设置保存的 JPEG Data URL。
 */
import { MAX_THEME_IMAGE_LENGTH } from "./settings";

const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

/** 按尺寸与质量逐级压缩，直到结果能放进设置文件 */
const COMPRESS_ATTEMPTS = [
  { maxDimension: 1920, quality: 0.85 },
  { maxDimension: 1600, quality: 0.78 },
  { maxDimension: 1280, quality: 0.72 },
];

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("无法解析图片文件，请更换一张图片"));
    };
    image.src = objectUrl;
  });
}

export async function readThemeImageFile(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("请选择 PNG、JPG、WebP 或 GIF 格式的图片");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error("图片大小不能超过 10MB");
  }

  const image = await loadImage(file);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (!naturalWidth || !naturalHeight) {
    throw new Error("无法读取图片尺寸，请更换一张图片");
  }

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("当前环境不支持图片处理");
  }

  try {
    for (const attempt of COMPRESS_ATTEMPTS) {
      const scale = Math.min(
        1,
        attempt.maxDimension / Math.max(naturalWidth, naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(naturalHeight * scale));

      // 统一导出为 JPEG：透明区域先铺白底，避免变黑
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL("image/jpeg", attempt.quality);
      if (dataUrl.length <= MAX_THEME_IMAGE_LENGTH) {
        return dataUrl;
      }
    }
    throw new Error("图片过大，压缩后仍超出限制，请更换尺寸更小的图片");
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
