import { readFirstColumn, downloadBatch } from './batch.mjs';
import { createLookup } from './lookup.mjs';

const byId = (id) => document.getElementById(id);
const form = byId('lookup-form');
const phone = byId('phone');
const lookupButton = byId('lookup-button');
const lookupStatus = byId('lookup-status');
const lookupResult = byId('lookup-result');
const databaseStatus = byId('database-status');
const dropZone = byId('drop-zone');
const fileInput = byId('batch-file');
const chooseFile = byId('choose-file');
const batchStatus = byId('batch-status');
const exportActions = byId('export-actions');
const preview = byId('preview');
const previewRows = byId('preview-rows');
const previewNote = byId('preview-note');
const resultFields = ['carrier', 'province', 'city'].map(byId);
const headers = Array.from(preview.querySelectorAll('th'), (element) => element.textContent);
const previewLimit = 12;
const statusMessages = {
  empty: '请输入手机号。',
  invalid: '请输入有效的中国大陆手机号。',
  missing: '号段库暂未收录这个号码。',
};

let database;
let batchRows = [];
let importRevision = 0;

function updateStatus(element, message, error = false) {
  element.textContent = message;
  element.classList.toggle('error', error);
  element.hidden = !message;
}

function resetLookup() {
  lookupResult.hidden = true;
  updateStatus(lookupStatus, '');
  phone.removeAttribute('aria-invalid');
}

phone.addEventListener('input', resetLookup);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!database) return;
  const [result] = database.lookup(phone.value);
  resetLookup();
  if (result.status === 'found') {
    resultFields.forEach((field, index) => {
      field.textContent = result.cells[index + 1] || '—';
    });
    lookupResult.hidden = false;
  } else {
    const invalid = result.status === 'invalid' || result.status === 'empty';
    updateStatus(lookupStatus, statusMessages[result.status], invalid);
    if (invalid) phone.setAttribute('aria-invalid', 'true');
  }
});

function showPreview(rows) {
  const displayed = rows.slice(0, previewLimit).map(({ cells }) => {
    const tr = document.createElement('tr');
    for (const value of cells) {
      tr.insertCell().textContent = value || '—';
    }
    return tr;
  });
  previewRows.replaceChildren(...displayed);
  preview.hidden = !rows.length;
  updateStatus(previewNote, rows.length > previewLimit ? `预览前 ${previewLimit} 条，导出包含全部结果。` : '');
}

async function processFile(file) {
  if (!database || !file) return;
  const revision = ++importRevision;
  batchRows = [];
  exportActions.hidden = true;
  showPreview([]);
  updateStatus(batchStatus, `正在处理 ${file.name}…`);
  try {
    const values = await readFirstColumn(file);
    const header = values.findIndex((value) => value.trim());
    const skip = header >= 0 && database.isHeader(values[header]) ? header : -1;
    const rows = [];
    for (const [index, value] of values.entries()) {
      if (index !== skip) {
        for (const row of database.lookup(value, true)) rows.push(row);
      }
      if ((index + 1) % 500 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (revision !== importRevision) return;
      }
    }
    if (revision !== importRevision) return;
    const matched = rows.filter((row) => row.status === 'found').length;
    batchRows = rows.map((row) => row.cells);
    exportActions.hidden = !rows.length;
    showPreview(rows);
    updateStatus(batchStatus, rows.length
      ? `${file.name} · 共 ${rows.length} 条，匹配 ${matched} 条。`
      : `${file.name} · 未找到可处理的记录。`);
  } catch (error) {
    if (revision === importRevision) updateStatus(batchStatus, error.message, true);
  }
}

chooseFile.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const [file] = fileInput.files;
  fileInput.value = '';
  void processFile(file);
});

dropZone.addEventListener('dragover', (event) => {
  event.preventDefault();
  if (database) dropZone.classList.add('active');
});
dropZone.addEventListener('dragleave', (event) => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove('active');
});
dropZone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropZone.classList.remove('active');
  const files = event.dataTransfer.files;
  if (database && files.length > 1) {
    updateStatus(batchStatus, '请一次导入一个文件。', true);
  } else {
    void processFile(files[0]);
  }
});

for (const format of ['xlsx', 'csv']) {
  byId(`export-${format}`).addEventListener('click', () => {
    if (!batchRows.length) return;
    try {
      downloadBatch([headers, ...batchRows], format);
    } catch (error) {
      updateStatus(batchStatus, error.message, true);
    }
  });
}

try {
  const response = await fetch(new URL('./engine.wasm', import.meta.url));
  if (!response.ok) throw new Error('号段库下载失败');
  database = await createLookup(await response.arrayBuffer());
  updateStatus(databaseStatus, '');
  lookupButton.disabled = false;
  chooseFile.disabled = false;
} catch {
  updateStatus(databaseStatus, '未能加载号段库，请刷新页面重试。', true);
}
