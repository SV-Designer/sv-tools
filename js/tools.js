export const TOOLS = [
  { id: 'gif', group: '圖', name: '圖 轉 GIF', desc: '把幾張圖排好，做成會動的圖', exts: ['jpg', 'png', 'webp'], multi: true },
  { id: 'compress-image', group: '圖', name: '壓縮圖', desc: '檔案變小，可以拉開對比前後', exts: ['jpg', 'png', 'webp', 'gif'], multi: true },
  { id: 'compress-pdf', group: 'PDF', name: '壓縮 PDF', desc: '寄信用或送印用，三種程度', exts: ['pdf'], multi: true },
  { id: 'merge-pdf', group: 'PDF', name: '合併 PDF', desc: '排好順序，接成一份', exts: ['pdf'], multi: true },
  { id: 'split-pdf', group: 'PDF', name: '拆分 PDF', desc: '拆成好幾份，或只取幾頁', exts: ['pdf'], multi: false },
  { id: 'image-to-pdf', group: '轉檔', name: '圖 轉 PDF', desc: '一張圖一頁，可排順序', exts: ['jpg', 'png', 'webp', 'gif'], multi: true },
  { id: 'pdf-to-image', group: '轉檔', name: 'PDF 轉 圖', desc: '每一頁存成 JPG 或 PNG', exts: ['pdf'], multi: false },
  { id: 'pdf-to-md', group: '轉檔', name: 'PDF 轉 md', desc: '取出文字，可以直接複製', exts: ['pdf'], multi: false },
  { id: 'excel-to-md', group: '轉檔', name: 'Excel 轉 md', desc: '表格變成純文字表格', exts: ['xlsx', 'xls', 'csv'], multi: false },
];
export const GROUPS = ['圖', 'PDF', '轉檔'];
export const extOf = (f) => {
  const e = (f.name || '').match(/\.([^.]+)$/)?.[1].toLowerCase();
  if (e) return e === 'jpeg' ? 'jpg' : e;
  return { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' }[f.type] || '';
};
const LABEL = { jpg: 'JPG', png: 'PNG', webp: 'WebP', gif: 'GIF', pdf: 'PDF', csv: 'CSV' };
export const kinds = (t) => (t.id === 'excel-to-md' ? 'Excel（xlsx、xls）、CSV' : t.exts.map((e) => LABEL[e]).join('、'));
