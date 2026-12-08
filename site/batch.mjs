const spreadsheet = globalThis.XLSX;
const textEncoder = new TextEncoder();

function decodeCsv(bytes) {
  let encoding = 'utf-8';
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  } else if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    encoding = 'utf-16le';
    start = 2;
  } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    encoding = 'utf-16be';
    start = 2;
  }
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes.subarray(start));
  } catch {
    if (encoding !== 'utf-8' || start !== 0) {
      throw new Error('CSV 编码无法识别，请转成 UTF-8 或 GB18030');
    }
    try {
      return new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    } catch {
      throw new Error('CSV 编码无法识别，请转成 UTF-8 或 GB18030');
    }
  }
}

function csvFirstColumn(text) {
  const directive = text.match(/^sep=(;|,|\t|\\t|tab)(?:\r\n|\r|\n)/i);
  let delimiter = ',';
  if (directive) {
    delimiter = /^(?:\t|\\t|tab)$/i.test(directive[1]) ? '\t' : directive[1];
    text = text.slice(directive[0].length);
  }

  const rows = [];
  let firstColumn = '';
  let currentCell = '';
  let column = 0;
  let quoted = false;
  let rowStarted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        currentCell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        currentCell += char;
      }
      continue;
    }
    if (char === '"' && currentCell === '') {
      quoted = true;
      rowStarted = true;
    } else if (char === delimiter) {
      if (column === 0) firstColumn = currentCell;
      currentCell = '';
      column += 1;
      rowStarted = true;
    } else if (char === '\r' || char === '\n') {
      rows.push(column === 0 ? currentCell : firstColumn);
      firstColumn = '';
      currentCell = '';
      column = 0;
      rowStarted = false;
      if (char === '\r' && text[index + 1] === '\n') index += 1;
    } else {
      currentCell += char;
      rowStarted = true;
    }
  }
  if (quoted) throw new Error('CSV 引号未闭合');
  if (rowStarted) rows.push(column === 0 ? currentCell : firstColumn);
  return rows;
}

function cellText(cell) {
  if (!cell || cell.v == null) return '';
  if (typeof cell.v === 'number' && Number.isInteger(cell.v)) {
    return cell.v.toFixed(0);
  }
  return String(cell.v);
}

function spreadsheetFirstColumn(bytes, extension) {
  const workbook = spreadsheet.read(bytes, { type: 'array', cellFormula: false });
  const name = workbook.SheetNames.find((candidate) => {
    const sheet = workbook.Sheets[candidate];
    return sheet && sheet['!type'] !== 'chart';
  });
  if (!name) throw new Error('Excel 文件没有工作表');

  const sheet = workbook.Sheets[name];
  const address = sheet['!ref'];
  if (!address) return [];
  const lastRow = spreadsheet.utils.decode_range(address).e.r + 1;
  const rows = [];
  for (let row = 1; row <= lastRow; row += 1) {
    rows.push(cellText(sheet[`A${row}`]));
  }
  if (extension === 'xlsx') {
    while (rows.length > 0 && rows.at(-1) === '') rows.pop();
  }
  return rows;
}

export async function readFirstColumn(file) {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  if (!['csv', 'xls', 'xlsx'].includes(extension)) {
    throw new Error('输入文件须为 .xls、.xlsx 或 .csv');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (extension === 'csv') return csvFirstColumn(decodeCsv(bytes));
  try {
    return spreadsheetFirstColumn(bytes, extension);
  } catch (error) {
    if (error.message === 'Excel 文件没有工作表') throw error;
    throw new Error(`无法读取 Excel：${error.message}`);
  }
}

function safeCsvCell(value, isPhone) {
  const text = String(value ?? '');
  const safe = isPhone && /^[\s]*[=+\-@]/u.test(text) ? `'${text}` : text;
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function encodeBatch(rows, format) {
  if (format === 'csv') {
    const content = rows.map((row, rowIndex) => row.map((cell, columnIndex) =>
      safeCsvCell(cell, rowIndex > 0 && columnIndex === 0)).join(',')).join('\r\n') + '\r\n';
    return new Blob([textEncoder.encode(`\ufeff${content}`)], { type: 'text/csv;charset=utf-8' });
  }
  if (format === 'xlsx') {
    if (rows.length > 1_048_576) throw new Error('Excel 超过最大行数，请改用 CSV 输出');
    const workbook = spreadsheet.utils.book_new();
    const worksheet = spreadsheet.utils.aoa_to_sheet(rows.map((row) => row.map((cell) => String(cell ?? ''))));
    spreadsheet.utils.book_append_sheet(workbook, worksheet, '归属地查询结果');
    const content = spreadsheet.write(workbook, { bookType: 'xlsx', type: 'array' });
    return new Blob([content], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  throw new Error('输出格式须为 CSV 或 XLSX');
}

export function downloadBatch(rows, format, filename = 'phone-region-results') {
  const blob = encodeBatch(rows, format);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
