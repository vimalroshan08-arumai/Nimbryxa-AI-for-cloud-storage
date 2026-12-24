import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { columnName, sheetWidth, type ExcelSheet, type ExcelWorkerResult } from "../lib/excelPreview";

const PAGE_ROWS = 100;
const PAGE_COLUMNS = 26;

export default function ExcelPreview({ url, name }: { url: string; name: string }) {
  const [sheets, setSheets] = useState<ExcelSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [rowPage, setRowPage] = useState(0);
  const [columnPage, setColumnPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let worker: Worker | undefined;
    let timer: number | undefined;
    setSheets([]);
    setSheetIndex(0);
    setRowPage(0);
    setColumnPage(0);
    setLoading(true);
    setError("");
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("The secure workbook link could not be opened.");
        const data = await response.arrayBuffer();
        if (controller.signal.aborted) return;
        if (data.byteLength > 25 * 1024 * 1024) throw new Error("This workbook exceeds the 25 MB preview limit.");
        worker = new Worker(new URL("../lib/excelPreview.worker.ts", import.meta.url), { type: "module" });
        const finish = () => { window.clearTimeout(timer); worker?.terminate(); setLoading(false); };
        worker.onmessage = ({ data: result }: MessageEvent<ExcelWorkerResult>) => {
          if (controller.signal.aborted) return;
          if ("error" in result) setError(result.error);
          else if (!result.sheets.length) setError("This workbook contains no sheets.");
          else setSheets(result.sheets);
          finish();
        };
        worker.onerror = () => {
          if (!controller.signal.aborted) { setError("The workbook preview could not be loaded."); finish(); }
        };
        timer = window.setTimeout(() => {
          setError("Workbook processing took too long. Download it to view the full file.");
          finish();
        }, 30_000);
        worker.postMessage(data, [data]);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "The workbook could not be opened.");
          setLoading(false);
        }
      }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); worker?.terminate(); };
  }, [url]);

  if (loading) return <p className="empty-state"><LoaderCircle className="spin" size={20} aria-hidden="true" /> Loading workbook…</p>;
  if (error) return <p className="inline-notice inline-notice--error" role="alert">{error}</p>;
  const sheet = sheets[sheetIndex];
  if (!sheet) return null;
  const width = sheetWidth(sheet.rows);
  const rowStart = rowPage * PAGE_ROWS;
  const columnStart = columnPage * PAGE_COLUMNS;
  const columns = Array.from({ length: Math.min(PAGE_COLUMNS, Math.max(0, width - columnStart)) }, (_, i) => columnStart + i);
  return <section className="excel-preview" aria-label={`Workbook preview of ${name}`}>
    <div className="excel-preview__tabs" role="group" aria-label="Worksheets">
      {sheets.map((item, index) => <button type="button" key={index} aria-pressed={index === sheetIndex}
        onClick={() => { setSheetIndex(index); setRowPage(0); setColumnPage(0); }}>{item.name}</button>)}
    </div>
    {sheet.truncated && <p className="muted-copy">Preview limited to 10,000 rows and 200 columns. Download for the full workbook.</p>}
    {!width || !sheet.rows.length ? <p className="empty-state">This worksheet is empty.</p> : <>
      <div className="excel-preview__scroll" tabIndex={0} aria-label="Scrollable worksheet">
        <table className="excel-preview__grid">
          <thead><tr><th aria-label="Row number" />{columns.map((col) => <th key={col} scope="col">{columnName(col)}</th>)}</tr></thead>
          <tbody>{sheet.rows.slice(rowStart, rowStart + PAGE_ROWS).map((row, index) => <tr key={rowStart + index}>
            <th scope="row">{rowStart + index + 1}</th>
            {columns.map((col) => <td key={col}>{row[col] ?? ""}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="excel-preview__pages">
        <button type="button" disabled={!rowPage} onClick={() => setRowPage(rowPage - 1)}>Previous rows</button>
        <span>Rows {rowStart + 1}–{Math.min(rowStart + PAGE_ROWS, sheet.rows.length)}</span>
        <button type="button" disabled={rowStart + PAGE_ROWS >= sheet.rows.length} onClick={() => setRowPage(rowPage + 1)}>Next rows</button>
        <button type="button" disabled={!columnPage} onClick={() => setColumnPage(columnPage - 1)}>Previous columns</button>
        <span>Columns {columnName(columnStart)}–{columnName(columnStart + columns.length - 1)}</span>
        <button type="button" disabled={columnStart + PAGE_COLUMNS >= width} onClick={() => setColumnPage(columnPage + 1)}>Next columns</button>
      </div>
    </>}
  </section>;
}
