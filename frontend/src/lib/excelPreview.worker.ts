import readExcelFile from "read-excel-file/web-worker";

const MAX_ROWS = 10_000;
const MAX_COLUMNS = 200;
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<ArrayBuffer>) => void;
  postMessage: (message: unknown) => void;
};

scope.onmessage = async ({ data }) => {
  try {
    const sheets = await readExcelFile(data, { trim: false });
    const result = sheets.map(({ sheet, data: rows }) => {
      const truncated = rows.length > MAX_ROWS || rows.slice(0, MAX_ROWS).some((row) => row.length > MAX_COLUMNS);
      return {
        name: sheet,
        truncated,
        rows: rows.slice(0, MAX_ROWS).map((row) => row.slice(0, MAX_COLUMNS).map((value) =>
          value instanceof Date ? value.toISOString().replace(/T00:00:00\.000Z$/, "").replace(/\.000Z$/, "Z") : value == null ? "" : String(value)
        )),
      };
    });
    scope.postMessage({ sheets: result });
  } catch {
    scope.postMessage({ error: "This workbook could not be read. It may be damaged or password protected." });
  }
};
