// Tolerant CSV parsing for product feeds. Pure functions, no network.
// - Delimiter auto-detection: comma or semicolon (Brazilian Excel exports
//   usually use semicolons because commas are the decimal separator).
// - Quoted fields, escaped quotes (""), CRLF and newlines inside quotes.
// - Optional UTF-8 BOM. Blank lines are skipped.

function detectDelimiter(text) {
  // Look at the first non-empty line, ignoring separators inside quotes.
  const firstLine = text.split(/\r\n|\r|\n/).find((line) => line.trim() !== '') ?? '';
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && ch === ',') commas += 1;
    else if (!inQuotes && ch === ';') semicolons += 1;
  }
  return semicolons > commas ? ';' : ',';
}

function parseRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldWasQuoted = false;

  const endField = () => {
    row.push(fieldWasQuoted ? field : field.trim());
    field = '';
    fieldWasQuoted = false;
  };
  const endRow = () => {
    endField();
    // Skip fully blank lines.
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.trim() === '') {
      inQuotes = true;
      fieldWasQuoted = true;
      field = '';
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      endRow();
    } else if (ch === '\n') {
      endRow();
    } else {
      field += ch;
    }
  }
  // Last line without a trailing newline.
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

/**
 * Parse CSV text with a header row.
 * Returns { records, headers, delimiter, warnings } where records are plain
 * objects keyed by the original header names. Unparseable/empty input yields
 * zero records (never throws).
 */
export function parseCsv(csvText) {
  const warnings = [];
  if (typeof csvText !== 'string' || csvText.trim() === '') {
    return { records: [], headers: [], delimiter: ',', warnings };
  }
  const text = csvText.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
  const rows = parseRows(text, delimiter);
  if (rows.length === 0) return { records: [], headers: [], delimiter, warnings };

  const headers = rows[0].map((h) => String(h).trim());
  if (headers.every((h) => h === '')) {
    warnings.push('Cabeçalho do CSV vazio: nenhuma linha foi reconhecida.');
    return { records: [], headers, delimiter, warnings };
  }

  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const cells = rows[r];
    if (cells.every((c) => String(c).trim() === '')) continue;
    const record = {};
    headers.forEach((header, index) => {
      if (header !== '') record[header] = cells[index] ?? '';
    });
    records.push(record);
  }
  if (records.length === 0) {
    warnings.push('CSV sem linhas de produto abaixo do cabeçalho.');
  }
  return { records, headers, delimiter, warnings };
}
