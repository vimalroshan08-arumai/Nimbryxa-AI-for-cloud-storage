export const FILE_FORMATS = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  avif: "image/avif",
  tif: "image/tiff",
  tiff: "image/tiff",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
} as const;

export const ALLOWED_FILE_TYPES = new Set<string>(Object.values(FILE_FORMATS));
export const FILE_ACCEPT = Object.keys(FILE_FORMATS).map((extension) => `.${extension}`).join(",");

export function fileMimeType(name: string, reportedType = ""): string | undefined {
  const extension = name.toLowerCase().split(".").pop() ?? "";
  if (!Object.prototype.hasOwnProperty.call(FILE_FORMATS, extension) || !name.includes(".")) return undefined;
  const canonical = FILE_FORMATS[extension as keyof typeof FILE_FORMATS];
  const reported = reportedType.toLowerCase().split(";")[0].trim();
  const aliases: Record<string, string[]> = {
    "text/csv": ["application/csv", "application/vnd.ms-excel", "text/plain"],
    "text/markdown": ["text/plain", "text/x-markdown"],
    "image/jpeg": ["image/jpg"],
    "image/bmp": ["image/x-ms-bmp"],
    "image/tiff": ["image/x-tiff"],
  };
  const officeZip = ["docx", "pptx", "xlsx"].includes(extension)
    && ["application/zip", "application/x-zip-compressed"].includes(reported);
  if (!reported || reported === "application/octet-stream" || reported === canonical || officeZip
    || aliases[canonical]?.includes(reported)) return canonical;
  return undefined;
}

export function isTextFormat(mime: string): boolean {
  return ["text/plain", "text/markdown", "text/csv"].includes(mime);
}
