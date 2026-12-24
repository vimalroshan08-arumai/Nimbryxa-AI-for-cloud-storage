const MAX_FRAME_DATA_URL_LENGTH = 320_000;
const MAX_VIDEO_SECONDS = 20 * 60;

async function canvasFrame(canvas: HTMLCanvasElement, seconds?: number) {
  let quality = 0.72;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrl.length > MAX_FRAME_DATA_URL_LENGTH && quality > 0.38) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  if (dataUrl.length > MAX_FRAME_DATA_URL_LENGTH) {
    throw new Error("This media frame is too detailed to send for indexing. Try a smaller image or shorter video.");
  }
  return { dataUrl, ...(seconds === undefined ? {} : { seconds }) };
}

export async function prepareMediaFrames(file: File): Promise<Array<{ dataUrl: string; seconds?: number }>> {
  if (file.type.startsWith("image/")) {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not prepare this image for AI indexing.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return [await canvasFrame(canvas)];
    } finally {
      bitmap.close();
    }
  }

  if (!file.type.startsWith("video/")) throw new Error("This file format cannot be indexed as media.");
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";
  const objectUrl = URL.createObjectURL(file);
  try {
    video.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Your browser could not decode this video format."));
    });
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await new Promise<void>((resolve, reject) => {
        video.onloadeddata = () => resolve();
        video.onerror = () => reject(new Error("The first video frame could not be decoded."));
      });
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error("The video duration could not be read.");
    }
    if (video.duration > MAX_VIDEO_SECONDS) {
      throw new Error("Videos longer than 20 minutes can be stored, but are not yet supported for AI indexing.");
    }
    const duration = Math.min(video.duration, MAX_VIDEO_SECONDS);
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 360;
    const scale = Math.min(1, 960 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not prepare video frames for AI indexing.");
    const times = [...new Set([0, duration * 0.33, duration * 0.66, Math.max(0, duration - 0.15)])];
    const frames: Array<{ dataUrl: string; seconds?: number }> = [];
    for (const seconds of times) {
      await new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error("A video frame could not be decoded."));
        video.currentTime = seconds;
      });
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(await canvasFrame(canvas, seconds));
    }
    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareMediaIndex(file: File) {
  const frames = await prepareMediaFrames(file);
  let text = "";
  if (file.type.startsWith("image/")) {
    const { extractImageText } = await import("./ocr");
    text = await extractImageText(file);
  }
  return { frames, text };
}
