export type ExcelSheet = { name: string; rows: string[][]; truncated: boolean };
export type ExcelWorkerResult = { sheets: ExcelSheet[] } | { error: string };

export function columnName(index: number): string {
  let name = "";
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    name = String.fromCharCode(65 + (value - 1) % 26) + name;
  }
  return name;
}

export function sheetWidth(rows: string[][]): number {
  return rows.reduce((width, row) => Math.max(width, row.length), 0);
}
