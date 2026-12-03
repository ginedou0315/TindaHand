'use strict';

const paths = {
  store:'<path d="M3 10h18l-2-6H5l-2 6Zm1 0v10h16V10M9 20v-6h6v6M3 10c0 4 4 4 4 0 0 4 5 4 5 0 0 4 5 4 5 0 0 4 4 4 4 0"/>',
  box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10m-4-16 9 4"/>',
  list:'<path d="M6 4h12v16H6zm3 5h6m-6 4h6m-6 4h4"/>',
  chart:'<path d="M4 4v16h16M8 16v-4m5 4V8m5 8V5"/>',
  scan:'<path d="M8 4H4v4m12-4h4v4m0 8v4h-4m-12-4v4h4m-1-12v8m3-8v8m4-8v8m3-8v8"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  alert:'<path d="M12 3 2 20h20L12 3zm0 6v5m0 3h.01"/>',
  wallet:'<path d="M20 8V6H4v12h16v-3m-5-7h6v7h-6a3.5 3.5 0 0 1 0-7zm2 3.5h.01"/>',
  camera:'<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="3"/>',
  edit:'<path d="m14 6 4 4M4 20l4-.8L20 7l-3-3L5 16z"/>'
};
const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">' + paths[name] + '</svg>';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const php = new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'});
const peso = cents => php.format(cents / 100);
const showMoney = cents => '<span class="money">' + peso(cents) + '</span>';
const toCents = value => Math.round(Number(value) * 100);
const form = $('#form');
const dialog = $('#dialog');
const storage = 'tinda:store:v1';
const categories = ['Beverages','Snacks','Pantry','Personal care','Household','Other'];
let state = read();
let editor = null;
let search = '';
let filter = 'all';
let period = 'today';
let toastTimer;

function read() {
  try { return JSON.parse(localStorage.getItem(storage)) || {products:[],moves:[]}; }
  catch { return {products:[],moves:[]}; }
}

async function change(apply) {
  const commit = () => {
    const next = read();
    apply(next);
    if (!validBackup(next)) throw new Error('Check the quantities and amounts before saving.');
    localStorage.setItem(storage,JSON.stringify(next));
    state = next;
    render();
  };
  if (navigator.locks) await navigator.locks.request(storage,commit);
  else commit();
}

function notify(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; },3500);
}

function localDay(date) {
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
}

function entries(range) {
  const now = new Date();
  const oldest = new Date(now.getFullYear(),now.getMonth(),now.getDate()-6);
  return state.moves.filter(move => {
    const date = new Date(move.at);
    return range === 'all' || (range === 'today' ? localDay(date) === localDay(now) : date >= oldest && date <= now);
  });
}

function totals(moves) {
  return moves.reduce((sum, move) => {
    if (move.kind === 'sale') {
      sum.sales += move.amount;
      sum.cogs += move.cost;
    } else if (move.kind === 'stock') sum.purchases += move.amount;
    else if (move.kind === 'expense') sum.expenses += move.amount;
    return sum;
  },{sales:0,cogs:0,purchases:0,expenses:0});
}

function stat(iconName, label, value) {
  return '<article class="stat"><span class="stat-icon">' + icon(iconName) + '</span><div><p>' + label + '</p><strong>' + value + '</strong></div></article>';
}

function inventory() {
  return '<section class="panel"><div class="panel-head"><div><h2>Inventory</h2><p>Track stock and prices for each product.</p></div><div class="tools"><input id="search" type="search" aria-label="Search products" placeholder="Search name or barcode" value="' + esc(search) + '"><select id="filter" aria-label="Stock filter"><option value="all">All stock</option><option value="low">Low or out of stock</option></select></div></div><div id="product-list"></div></section>';
}

function renderProducts() {
  const list = $('#product-list');
  if (!list) return;
  $('#filter').value = filter;
  if (!state.products.length) {
    list.innerHTML = '<div class="empty"><span>' + icon('box') + '</span><h3>Your shelf is empty</h3><p>Add a product using its barcode or enter its details by hand.</p><button class="button green" data-action="add">' + icon('plus') + ' Add first product</button></div>';
    return;
  }
  const term = search.trim().toLowerCase();
  const products = state.products.filter(p => (filter === 'all' || p.qty <= p.low) && (p.name.toLowerCase().includes(term) || p.barcode.includes(term)));
  if (!products.length) {
    list.innerHTML = '<div class="empty"><h3>No matching products</h3><p>Try a different search or stock filter.</p></div>';
    return;
  }
  list.innerHTML = '<div class="scroll"><table class="table inventory"><thead><tr><th>Product</th><th>On hand</th><th>Last unit cost</th><th>Selling price</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' + products.map(p => {
    const status = !p.qty ? 'out' : p.qty <= p.low ? 'low' : '';
    return '<tr><td><div class="product"><span class="product-icon">' + icon('box') + '</span><div><strong>' + esc(p.name) + '</strong><small>' + esc(p.category) + (p.barcode ? ' · ' + esc(p.barcode) : '') + '</small></div></div></td><td data-label="On hand"><span class="badge ' + status + '">' + p.qty + ' ' + (status === 'low' ? '· Low' : status === 'out' ? '· Out' : 'pcs') + '</span></td><td data-label="Cost">' + showMoney(p.priceCost) + '</td><td data-label="Price">' + showMoney(p.price) + '</td><td class="actions"><button class="button outline" data-action="stock" data-id="' + p.id + '">Stock in</button><button class="button green" data-action="sale" data-id="' + p.id + '"' + (p.qty ? '' : ' disabled') + '>Sell</button><button class="icon-button" aria-label="Edit ' + esc(p.name) + '" data-action="edit" data-id="' + p.id + '">' + icon('edit') + '</button></td></tr>';
  }).join('') + '</tbody></table></div>';
}

function activity() {
  const labels = {opening:'Opening stock',stock:'Stock in',sale:'Sale',expense:'Expense'};
  const rows = state.moves.slice().reverse().map(move => '<tr><td>' + esc(new Date(move.at).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:'short'})) + '</td><td>' + labels[move.kind] + '</td><td>' + esc(move.name) + '</td><td>' + (move.qty || '—') + '</td><td>' + showMoney(move.amount) + '</td></tr>').join('');
  return '<section class="panel"><div class="panel-head"><div><h2>Activity</h2><p>Stock purchases, sales, and expenses.</p></div><button class="button outline" data-action="expense">' + icon('plus') + ' Record expense</button></div>' + (rows ? '<div class="scroll"><table class="table"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>Qty</th><th>Amount</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty"><h3>No activity yet</h3><p>New transactions will appear here.</p></div>') + '</section>';
}

function earnings() {
  const t = totals(entries(period));
  const values = [['Sales revenue',t.sales],['Cost of goods sold',t.cogs],['Gross profit',t.sales-t.cogs],['Recorded expenses',t.expenses],['Profit after recorded expenses',t.sales-t.cogs-t.expenses],['Cash spent on restocks',t.purchases],['Current inventory value',state.products.reduce((sum,p)=>sum+p.value,0)]];
  return '<section class="panel"><div class="panel-head"><div><h2>Earnings</h2><p>Profit uses the cost of stock sold. Inventory value is current.</p></div><div class="tools"><select id="period" class="range" aria-label="Reporting period"><option value="today">Today</option><option value="week">Last 7 days</option><option value="all">All time</option></select><button class="button outline" data-action="expense">' + icon('plus') + ' Record expense</button></div></div><div class="report-grid">' + values.map(([label,value])=>'<article class="report"><p>'+label+'</p><strong>'+peso(value)+'</strong></article>').join('') + '</div></section>';
}

function render() {
  const tab = ['activity','earnings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'inventory';
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  const today = totals(entries('today'));
  const low = state.products.filter(p => p.qty <= p.low).length;
  $('#dashboard').innerHTML = '<div class="stats">' + stat('box','Products',state.products.length) + stat('alert','Low or out of stock',low) + stat('chart','Sales today',peso(today.sales)) + stat('wallet','Gross profit today',peso(today.sales-today.cogs)) + '</div>' + {inventory,activity,earnings}[tab]();
  renderProducts();
  if ($('#period')) $('#period').value = period;
}

const limits = {qty:1000000, cents:100000000};
const decimal = cents => (cents / 100).toFixed(2);
const field = (label, name, attrs, value='') => '<label class="field">' + label + '<input name="' + name + '" ' + attrs + ' value="' + esc(value) + '"></label>';
const amountAttrs = 'type="number" inputmode="decimal" min="0" max="1000000" step="0.01"';
const qtyAttrs = 'type="number" inputmode="numeric" min="0" max="1000000" step="1" required';
const cameraField = (kind,label,name,value='',required=false) => '<div class="field"><label for="input-' + name + '">' + label + '</label><div class="inline"><input id="input-' + name + '" name="' + name + '" maxlength="' + (kind === 'name' ? '100' : '64') + '" ' + (required ? 'required ' : '') + (kind === 'barcode' ? 'inputmode="numeric" ' : '') + 'value="' + esc(value) + '"><button class="icon-button" type="button" data-photo="' + kind + '" aria-label="Take ' + (kind === 'name' ? 'product label' : 'barcode') + ' photo">' + icon('camera') + '</button></div><input type="file" accept="image/*" capture="environment" data-file="' + kind + '" hidden><p class="help" data-photo-status="' + kind + '" role="status"></p></div>';

function itemForm(product, barcode) {
  const options = categories.map(category => '<option' + (category === product?.category ? ' selected' : '') + '>' + category + '</option>').join('');
  return cameraField('name','Product name','name',product?.name,true) +
    cameraField('barcode','Barcode (optional)','barcode',product?.barcode ?? barcode) +
    '<label class="field">Category<select name="category">' + options + '</select></label>' +
    '<div class="field-grid">' +
    field('Unit cost (₱)','cost',amountAttrs + ' required' + (product ? ' readonly' : ''),product ? decimal(product.priceCost) : '') +
    field('Target markup (%)','markup','type="number" inputmode="decimal" min="0" max="1000" step="0.1" required',product?.markup ?? 20) +
    field('Nearby shelf price (₱)','market',amountAttrs,product?.market == null ? '' : decimal(product.market)) +
    field('Selling price (₱)','price',amountAttrs + ' required',product ? decimal(product.price) : '') +
    (product ? '' : field('Starting quantity','qty',qtyAttrs,0)) +
    field('Low-stock alert at','low',qtyAttrs,product?.low ?? 5) +
    '</div><div id="quote" class="quote"></div>';
}

function openEditor(kind, id=null, barcode='') {
  const product = state.products.find(p => p.id === id);
  if (id && !product) return;
  editor = {kind,id};
  $('#error').textContent = '';
  $('#submit').disabled = false;
  const titles = {add:'Add product',edit:'Edit product',stock:'Stock in',sale:'Record sale',scan:'Find by barcode',expense:'Record expense',restore:'Restore backup'};
  $('#dialog-title').textContent = titles[kind];
  $('#submit').textContent = {scan:'Find product',restore:'Replace records'}[kind] || 'Save';
  let fields = '';
  if (kind === 'add' || kind === 'edit') fields = itemForm(product,barcode);
  if (kind === 'scan') fields = cameraField('barcode','Barcode','barcode','',true) + '<p class="help">Photograph the printed bars, or type the numbers underneath.</p><div id="scan-result"></div>';
  if (kind === 'stock' || kind === 'sale') {
    fields = '<p class="help">' + esc(product.name) + ' · ' + product.qty + ' pcs on hand</p>' +
      field('Quantity','qty',qtyAttrs.replace('min="0"','min="1"').replace('max="1000000"',kind === 'sale' ? 'max="' + product.qty + '"' : 'max="1000000"'),1) +
      field(kind === 'stock' ? 'Purchase cost per piece (₱)' : 'Selling price per piece (₱)','amount',amountAttrs + ' required',decimal(kind === 'stock' ? product.priceCost : product.price)) +
      '<div id="quote" class="quote"></div>';
  }
  if (kind === 'expense') fields = field('Expense description','name','maxlength="100" required') + field('Amount (₱)','amount',amountAttrs + ' required');
  if (kind === 'restore') fields = '<p class="help">Restoring will replace this browser’s current products and transactions. Download a backup first if you want to keep them.</p>';
  $('#fields').innerHTML = fields;
  updateQuote();
  if (!dialog.open) dialog.showModal();
  $('#fields input:not([type=file])')?.focus();
}

function quote() {
  if (!form.elements.cost?.value || !form.elements.markup?.value) return null;
  const cost = toCents(form.elements.cost.value);
  const target = Math.round(cost * (1 + Number(form.elements.markup.value)/100));
  const market = form.elements.market.value ? toCents(form.elements.market.value) : null;
  return {cost, target, market, suggested:market > cost ? Math.min(target,market) : target};
}

function updateQuote() {
  const box = $('#quote');
  if (!box) return;
  if (editor.kind === 'stock' || editor.kind === 'sale') {
    box.textContent = 'Total ' + peso(Number(form.elements.qty.value) * toCents(form.elements.amount.value));
    return;
  }
  const offer = quote();
  if (!offer) {
    box.textContent = 'Enter your cost and target markup to get a suggested price.';
    return;
  }
  const {cost,market,suggested} = offer;
  const price = form.elements.price.value === '' ? null : toCents(form.elements.price.value);
  const margin = price === null ? '' : '<p>Markup at selling price ' + (cost ? (((price-cost)/cost)*100).toFixed(1) + '%' : '—') + ' · ' + peso(price-cost) + ' above unit cost</p>';
  const basis = market == null ? 'Uses your target markup. Enter a nearby shelf price to compare.' : market <= cost ? 'The nearby price is at or below your cost. This suggestion uses your target markup.' : 'Uses your target markup, capped at the nearby price you entered.';
  box.innerHTML = '<p><strong>Suggested price ' + peso(suggested) + '</strong></p><p>' + basis + '</p>' + margin + ' <button class="text-button" type="button" data-use-price="' + suggested + '">Use suggested price</button>';
}

const barcodeOf = value => String(value).trim().replace(/\s+/g,'');
const barcodeKey = value => /^0\d{12}$/.test(value) ? value.slice(1) : value;
const numeric = (value,max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
const barcodeValid = value => typeof value === 'string' && value.length <= 64 && (value === '' || /^[\w.-]+$/.test(value));
const idValid = value => typeof value === 'string' && /^[\w-]{1,80}$/.test(value);
const nameValid = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100;

function validBackup(data) {
  if (!data || !Array.isArray(data.products) || !Array.isArray(data.moves)) return false;
  const ids = new Set(), codes = new Set();
  for (const p of data.products) {
    if (!p || !idValid(p.id) || ids.has(p.id) || !nameValid(p.name) || !categories.includes(p.category) || !barcodeValid(p.barcode) || (p.barcode && codes.has(barcodeKey(p.barcode)))) return false;
    if (!numeric(p.qty,limits.qty) || !numeric(p.low,limits.qty) || !numeric(p.value,limits.qty*limits.cents) || (!p.qty && p.value) || !numeric(p.price,limits.cents) || !numeric(p.priceCost,limits.cents) || (p.market !== null && !numeric(p.market,limits.cents)) || !Number.isFinite(p.markup) || p.markup < 0 || p.markup > 1000) return false;
    ids.add(p.id);
    if (p.barcode) codes.add(barcodeKey(p.barcode));
  }
  return data.moves.every(m => m && ['opening','stock','sale','expense'].includes(m.kind) && nameValid(m.name) && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) && numeric(m.qty,limits.qty) && numeric(m.amount,limits.qty*limits.cents) && numeric(m.cost,limits.qty*limits.cents));
}

function move(next,kind,name,qty,amount,cost=0) {
  next.moves.push({kind,name,qty,amount,cost,at:new Date().toISOString()});
}

function applyEntry(next, info, data) {
  const product = next.products.find(p => p.id === info.id);
  if (info.id && !product) throw new Error('This product no longer exists.');
  const val = name => String(data.get(name) ?? '').trim();
  if (info.kind === 'add' || info.kind === 'edit') {
    const name = val('name');
    const barcode = barcodeOf(val('barcode'));
    if (!nameValid(name)) throw new Error('Enter a product name.');
    if (!barcodeValid(barcode)) throw new Error('Use letters, numbers, dots, or dashes in the barcode.');
    if (barcode && next.products.some(p => barcodeKey(p.barcode) === barcodeKey(barcode) && p.id !== info.id)) throw new Error('This barcode already belongs to a product. Find it using Scan barcode.');
    const fields = {name,barcode,category:val('category'),low:Number(val('low')),price:toCents(val('price')),markup:Number(val('markup')),market:val('market') ? toCents(val('market')) : null};
    if (product) Object.assign(product,fields);
    else {
      const qty = Number(val('qty')), priceCost = toCents(val('cost'));
      next.products.push({id:crypto.randomUUID(),qty,value:qty*priceCost,priceCost,...fields});
      if (qty) move(next,'opening',name,qty,qty*priceCost);
    }
  } else if (info.kind === 'stock' || info.kind === 'sale') {
    const qty = Number(val('qty'));
    const amount = toCents(val('amount'));
    if (!Number.isInteger(qty) || qty < 1) throw new Error('Enter a positive whole number of pieces.');
    if (info.kind === 'sale') {
      if (qty > product.qty) throw new Error('Only ' + product.qty + ' pieces are available.');
      const cost = Math.round(product.value / product.qty * qty);
      product.value -= cost;
      product.qty -= qty;
      move(next,'sale',product.name,qty,qty*amount,cost);
    } else {
      product.qty += qty;
      product.value += qty*amount;
      product.priceCost = amount;
      move(next,'stock',product.name,qty,qty*amount);
    }
  } else if (info.kind === 'expense') {
    const amount = toCents(val('amount'));
    if (!nameValid(val('name')) || amount <= 0) throw new Error('Enter an expense description and an amount above zero.');
    move(next,'expense',val('name'),0,amount);
  } else if (info.kind === 'restore') {
    next.products = info.backup.products;
    next.moves = info.backup.moves;
  }
}

function barcodeResult() {
  const field = form.elements.barcode;
  const barcode = barcodeOf(field.value);
  if (!barcodeValid(barcode) || !barcode) throw new Error('Enter a valid barcode.');
  field.value = barcode;
  const product = state.products.find(p => barcodeKey(p.barcode) === barcodeKey(barcode));
  $('#scan-result').innerHTML = product
    ? '<div class="quote"><strong>' + esc(product.name) + '</strong><p>' + product.qty + ' pcs on hand · ' + peso(product.price) + '</p><div class="form-actions"><button type="button" class="button outline" data-action="stock" data-id="' + product.id + '">Stock in</button><button type="button" class="button green" data-action="sale" data-id="' + product.id + '"' + (product.qty ? '' : ' disabled') + '>Sell</button></div></div>'
    : '<div class="quote"><p>No product uses this barcode yet.</p><button type="button" class="button outline" data-action="add" data-barcode="' + esc(barcode) + '">Add this product</button></div>';
}

const libraries = new Map();
function loadScript(url) {
  if (!libraries.has(url)) {
    libraries.set(url,new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.onload = resolve;
      script.onerror = () => { libraries.delete(url); script.remove(); reject(new Error('Could not load the photo reader.')); };
      document.head.append(script);
    }));
  }
  return libraries.get(url);
}

async function decodeBarcode(file) {
  const url = URL.createObjectURL(file);
  let reader;
  try {
    if ('BarcodeDetector' in window && 'createImageBitmap' in window) {
      let bitmap;
      try {
        bitmap = await createImageBitmap(file);
        const supported = await BarcodeDetector.getSupportedFormats();
        const formats = ['ean_13','ean_8','upc_a','upc_e','code_128','code_39','itf'].filter(format => supported.includes(format));
        const hits = formats.length ? await new BarcodeDetector({formats}).detect(bitmap) : [];
        if (hits.length) return hits[0].rawValue;
      } catch {} finally { bitmap?.close(); }
    }
    await loadScript('vendor/zxing.min.js');
    reader = new ZXing.BrowserMultiFormatReader();
    const result = await reader.decodeFromImageUrl(url);
    return result.getText();
  } finally {
    reader?.reset();
    URL.revokeObjectURL(url);
  }
}

async function readLabel(file) {
  const cdn = 'https://cdn.jsdelivr.net/npm/';
  await loadScript(cdn + 'tesseract.js@6.0.1/dist/tesseract.min.js');
  const worker = await Tesseract.createWorker('eng',1,{
    workerPath:cdn + 'tesseract.js@6.0.1/dist/worker.min.js',
    corePath:cdn + 'tesseract.js-core@6.0.0',
    langPath:'https://tessdata.projectnaptha.com/4.0.0'
  });
  try {
    const {data} = await worker.recognize(file);
    const text = data.text.split(/\r?\n/).map(line=>line.trim()).find(line=>/[a-z]/i.test(line));
    if (!text) throw new Error('No label text found.');
    return text.slice(0,100);
  } finally { await worker.terminate(); }
}

for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon);
$('#add').addEventListener('click',() => openEditor('add'));
$('#scan').addEventListener('click',() => openEditor('scan'));
$('#close').addEventListener('click',() => dialog.close());

document.body.addEventListener('click',event => {
  const button = event.target.closest('button');
  if (!button) return;
  const {action,id,barcode,photo,usePrice} = button.dataset;
  if (action) {
    openEditor(action,id,barcode);
  } else if (photo) {
    form.querySelector('[data-file="' + photo + '"]').click();
  } else if (usePrice != null) {
    form.elements.price.value = decimal(Number(usePrice));
    updateQuote();
    form.elements.price.focus();
  }
});

form.addEventListener('input',event => {
  if (event.target.name === 'barcode' && $('#scan-result')) $('#scan-result').replaceChildren();
  $('#error').textContent = '';
  updateQuote();
});
form.addEventListener('change',async event => {
  const picker = event.target;
  const type = picker.dataset.file;
  const file = picker.files?.[0];
  if (!type || !file) return;

  const status = form.querySelector('[data-photo-status="' + type + '"]');
  const target = type === 'barcode' ? form.elements.barcode : form.elements.name;
  const originalValue = target.value;
  const photoButton = form.querySelector('[data-photo="' + type + '"]');
  picker.value = '';
  photoButton.disabled = true;
  status.textContent = type === 'barcode' ? 'Reading barcode…' : 'Reading label text…';
  try {
    const value = await (type === 'barcode' ? decodeBarcode(file) : readLabel(file));
    if (!status.isConnected || !dialog.open) return;
    if (type === 'barcode' && !barcodeValid(barcodeOf(value))) throw new Error('Unsupported barcode.');
    if (target.value !== originalValue) {
      status.textContent = 'Photo read. Your typed value was kept.';
      return;
    }
    target.value = type === 'barcode' ? barcodeOf(value) : value;
    status.textContent = type === 'barcode' ? 'Barcode found.' : 'Check the suggested name and edit it if needed.';
    if (editor.kind === 'scan') barcodeResult();
  } catch {
    status.textContent = type === 'barcode' ? 'Couldn’t read the barcode. Try a brighter, closer photo or type the code.' : 'Couldn’t read the label. Try a closer photo or type the name.';
  } finally { photoButton.disabled = false; }
});

form.addEventListener('submit',async event => {
  event.preventDefault();
  if ($('#submit').disabled) return;
  const info = editor;
  if (info.kind === 'scan') {
    try { barcodeResult(); } catch (error) { $('#error').textContent = error.message; }
    return;
  }
  const data = new FormData(form);
  $('#submit').disabled = true;
  try {
    await change(next => applyEntry(next,info,data));
    if (editor === info) dialog.close();
    notify({add:'Product added.',edit:'Product updated.',sale:'Sale recorded.',stock:'Stock added.',expense:'Expense recorded.',restore:'Store records restored.'}[info.kind]);
  } catch (error) {
    const message = error.name === 'QuotaExceededError' ? 'Browser storage is full. Download a backup before making changes.' : error.message;
    if (editor === info) $('#error').textContent = message;
    else notify(message);
  } finally {
    if (editor === info) $('#submit').disabled = false;
  }
});

$('#dashboard').addEventListener('input',event => {
  if (event.target.id === 'search') { search = event.target.value; renderProducts(); }
});
$('#dashboard').addEventListener('change',event => {
  if (event.target.id === 'filter') { filter = event.target.value; renderProducts(); }
  if (event.target.id === 'period') {
    period = event.target.value;
    render();
    $('#period').focus();
  }
});
$('#backup').addEventListener('click',() => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(read(),null,2)],{type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'tindahand-backup.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),1000);
});
$('#restore').addEventListener('click',() => $('#backup-file').click());
$('#backup-file').addEventListener('change',async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    if (!validBackup(backup)) throw new Error();
    openEditor('restore');
    editor.backup = backup;
  } catch { notify('This file isn’t a valid TindaHand backup.'); }
});
window.addEventListener('hashchange',render);
window.addEventListener('storage',event => {
  if (event.key === storage || event.key === null) {
    state = read();
    render();
  }
});
document.addEventListener('visibilitychange',() => { if (!document.hidden && !dialog.open) render(); });
render();
