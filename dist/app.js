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
const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor : null;
const preferences = native?.Plugins.Preferences;
let writeQueue = Promise.resolve();
const categories = ['Beverages','Snacks','Pantry','Personal care','Household','Other'];
let state = read();
let editor = null;
let search = '';
let filter = 'all';
let period = 'today';
let toastTimer;
let undoSaleId;
let pickerSearch = '';

function read() {
  try { return JSON.parse(localStorage.getItem(storage)) || {products:[],moves:[]}; }
  catch { return {products:[],moves:[]}; }
}

async function loadNativeStore() {
  if (!preferences) return;
  const {value} = await preferences.get({key:storage});
  if (value !== null) {
    const saved = JSON.parse(value);
    if (!validBackup(saved)) throw new Error('Saved store records could not be read.');
    state = saved;
  } else if (state.products.length || state.moves.length || state.profile) {
    await preferences.set({key:storage,value:JSON.stringify(state)});
  }
}

async function change(apply) {
  const commit = async () => {
    await ready;
    const next = preferences ? structuredClone(state) : read();
    apply(next);
    if (!validBackup(next)) throw new Error('Check the quantities and amounts before saving.');
    const value = JSON.stringify(next);
    if (preferences) await preferences.set({key:storage,value});
    else localStorage.setItem(storage,value);
    state = next;
    render();
  };
  if (!preferences && navigator.locks) return navigator.locks.request(storage,commit);
  const pending = writeQueue.then(commit);
  writeQueue = pending.catch(() => {});
  return pending;
}

function notify(message, saleId=null) {
  $('#toast-message').textContent = message;
  undoSaleId = saleId;
  $('#undo').hidden = !saleId;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $('#toast-message').textContent = '';
    $('#undo').hidden = true;
    undoSaleId = null;
  },saleId ? 15000 : 3500);
}

function balances(moves) {
  const accounts = new Map();
  for (const move of moves) {
    if (!move.customer || !['sale','payment'].includes(move.kind)) continue;
    const key = move.customer.toLocaleLowerCase('en-PH');
    const account = accounts.get(key) || {name:move.customer,balance:0};
    account.balance += move.kind === 'sale' ? move.amount : -move.amount;
    accounts.set(key,account);
  }
  return [...accounts.values()].filter(account => account.balance > 0);
}

function home() {
  const shortcut = (kind, name, detail, symbol) => '<button class="shortcut" data-action="' + kind + '"><span>' + icon(symbol) + '</span><strong>' + name + '</strong><small>' + detail + '</small></button>';
  const sold = state.moves.filter(move => move.kind === 'sale' && move.productId);
  const ranks = new Map();
  for (const sale of sold) ranks.set(sale.productId,(ranks.get(sale.productId) || 0) + sale.qty);
  const favorites = state.products.filter(p=>p.qty && ranks.has(p.id)).sort((a,b)=>ranks.get(b.id)-ranks.get(a.id)).slice(0,4);
  return '<section class="shortcuts" aria-label="Store shortcuts">' +
    shortcut('pickSale','Benta','Record a sale','wallet') +
    shortcut('pickStock','Dagdag paninda','Add new stock','box') +
    shortcut('shopping','Bibilhin ulit','See what needs restocking','list') +
    '</section>' + (favorites.length ? '<section class="panel"><div class="panel-head"><h2>Madalas mabenta</h2></div><div class="favorite-list">' + favorites.map(p=>'<button class="button outline" data-action="sale" data-id="' + p.id + '">' + esc(p.name) + ' · ' + peso(p.price) + '</button>').join('') + '</div></section>' : '');
}

function shopping() {
  const low = state.products.filter(p=>p.qty <= p.low).sort((a,b)=>a.qty-b.qty);
  return '<section class="panel"><div class="panel-head"><div><h2>Bibilhin ulit</h2><p>Low and sold-out products for your next supplier run.</p></div></div>' + (low.length ? '<ul class="plain-list">' + low.map(p=>'<li><div><strong>' + esc(p.name) + '</strong><p>' + p.qty + ' pcs left · Alert at ' + p.low + '</p></div><button class="button outline" data-action="stock" data-id="' + p.id + '">Dagdag</button></li>').join('') + '</ul>' : '<p class="empty">No products need restocking.</p>') + '</section>';
}

function utang() {
  const accounts = balances(state.moves);
  return '<section class="panel"><div class="panel-head"><div><h2>Utang</h2><p>See what customers owe and record partial payments.</p></div></div>' + (accounts.length ? '<ul class="plain-list">' + accounts.map(a=>'<li><div><strong>' + esc(a.name) + '</strong><p>' + peso(a.balance) + ' still owed</p></div><button class="button outline" data-action="payment" data-customer="' + esc(a.name) + '">Record payment</button></li>').join('') + '</ul>' : '<p class="empty">No unpaid balances.</p>') + '</section>';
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
      if (move.costPending) sum.pending += 1;
      if (!move.customer) sum.cash += move.amount;
    } else if (move.kind === 'stock') sum.purchases += move.amount;
    else if (move.kind === 'expense') sum.expenses += move.amount;
    else if (move.kind === 'payment') sum.cash += move.amount;
    return sum;
  },{sales:0,cogs:0,purchases:0,expenses:0,pending:0,cash:0});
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
    return '<tr><td><div class="product"><span class="product-icon">' + icon('box') + '</span><div><strong>' + esc(p.name) + '</strong><small>' + esc(p.category) + (p.barcode ? ' · ' + esc(p.barcode) : '') + '</small></div></div></td><td data-label="On hand"><span class="badge ' + status + '">' + p.qty + ' ' + (status === 'low' ? '· Low' : status === 'out' ? '· Out' : 'pcs') + '</span></td><td data-label="Cost">' + (p.costKnown === false ? '—' : showMoney(p.priceCost)) + '</td><td data-label="Price">' + showMoney(p.price) + '</td><td class="actions"><button class="button outline" data-action="stock" data-id="' + p.id + '">Stock in</button><button class="button green" data-action="sale" data-id="' + p.id + '"' + (p.qty ? '' : ' disabled') + '>Sell</button><button class="icon-button" aria-label="Edit ' + esc(p.name) + '" data-action="edit" data-id="' + p.id + '">' + icon('edit') + '</button><button class="button outline" data-action="adjust" data-id="' + p.id + '">Ayusin</button></td></tr>';
  }).join('') + '</tbody></table></div>';
}

function activity() {
  const labels = {opening:'Opening stock',stock:'Stock in',sale:'Sale',expense:'Expense',adjust:'Stock correction',payment:'Utang payment'};
  const rows = state.moves.slice().reverse().map(move => '<tr><td>' + esc(new Date(move.at).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:'short'})) + '</td><td>' + labels[move.kind] + '</td><td>' + esc(move.name + (move.customer && move.kind === 'sale' ? ' · Utang: ' + move.customer : '')) + '</td><td>' + (move.qty || '—') + '</td><td>' + showMoney(move.amount) + '</td></tr>').join('');
  return '<section class="panel"><div class="panel-head"><div><h2>Activity</h2><p>Stock purchases, sales, and expenses.</p></div><button class="button outline" data-action="expense">' + icon('plus') + ' Record expense</button></div>' + (rows ? '<div class="scroll"><table class="table"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>Qty</th><th>Amount</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty"><h3>No activity yet</h3><p>New transactions will appear here.</p></div>') + '</section>';
}

function earnings() {
  const t = totals(entries(period));
  const pending = t.pending ? 'Pending cost' : null;
  const outstanding = balances(state.moves).reduce((sum,account)=>sum+account.balance,0);
  const values = [['Sales revenue',peso(t.sales)],['Cash collected',peso(t.cash)],['Unpaid utang (current)',peso(outstanding)],['Cost of goods sold',pending || peso(t.cogs)],['Gross profit',pending || peso(t.sales-t.cogs)],['Recorded expenses',peso(t.expenses)],['Profit after recorded expenses',pending || peso(t.sales-t.cogs-t.expenses)],['Cash spent on restocks',peso(t.purchases)],['Current known inventory value',peso(state.products.reduce((sum,p)=>sum+p.value,0))]];
  return '<section class="panel"><div class="panel-head"><div><h2>Earnings</h2><p>Profit uses the cost of stock sold. Inventory value is current.</p></div><div class="tools"><select id="period" class="range" aria-label="Reporting period"><option value="today">Today</option><option value="week">Last 7 days</option><option value="all">All time</option></select><a class="button outline" href="#activity">Activity</a><button class="button outline" data-action="expense">' + icon('plus') + ' Record expense</button></div></div><div class="report-grid">' + values.map(([label,value])=>'<article class="report"><p>'+label+'</p><strong>'+value+'</strong></article>').join('') + '</div></section>';
}

function render() {
  $('#store-name').textContent = state.profile?.storeName || 'My tindahan.';
  $('#store-owner').textContent = state.profile?.ownerName ? 'Owner: ' + state.profile.ownerName : '';
  $('#store-owner').hidden = !state.profile?.ownerName;
  const tab = ['inventory','activity','earnings','shopping','utang'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  const today = totals(entries('today'));
  const low = state.products.filter(p => p.qty <= p.low).length;
  $('#dashboard').innerHTML = '<div class="stats">' + stat('box','Products',state.products.length) + stat('alert','Low or out of stock',low) + stat('chart','Sales today',peso(today.sales)) + stat('wallet','Gross profit today',(today.pending ? 'Pending cost' : peso(today.sales-today.cogs))) + '</div>' + {home,inventory,activity,earnings,shopping,utang}[tab]();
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
    '<div class="field-grid">' +
    field('Selling price (₱)','price',amountAttrs + ' required',product ? decimal(product.price) : '') +
    (product ? '' : field('Pieces on hand','qty',qtyAttrs,0)) + '</div>' +
    '<details class="optional"' + (product ? ' open' : '') + '><summary>Cost, barcode, and pricing options</summary>' +
    cameraField('barcode','Barcode','barcode',product?.barcode ?? barcode) +
    '<label class="field">Category<select name="category">' + options + '</select></label>' +
    '<div class="field-grid">' +
    field('Unit cost (₱)','cost',amountAttrs + (product && product.costKnown !== false ? ' readonly' : ''),product && product.costKnown !== false ? decimal(product.priceCost) : '') +
    field('Target markup (%)','markup','type="number" inputmode="decimal" min="0" max="1000" step="0.1" required',product?.markup ?? 20) +
    field('Nearby shelf price (₱)','market',amountAttrs,product?.market == null ? '' : decimal(product.market)) +
    field('Low-stock alert at','low',qtyAttrs,product?.low ?? 5) +
    '</div><div id="quote" class="quote"></div></details>';
}

const sample = {name:'Kape (practice)',qty:10,price:1500};

function saleForm(product, practice) {
  return '<p class="help">' + esc(product.name) + ' · ' + product.qty + ' pcs · ' + peso(product.price) + ' each</p>' +
    (practice ? '<p class="quote">Practice only. Sell two sachets and enter ₱50 as the amount received.</p>' : '') +
    '<label class="field" for="sale-qty">Pieces</label><div class="quantity"><button type="button" class="button outline" data-step="-1" aria-label="One fewer piece">−</button><input id="sale-qty" name="qty" type="number" inputmode="numeric" min="1" max="' + product.qty + '" value="1" required><button type="button" class="button outline" data-step="1" aria-label="One more piece">+</button></div>' +
    (practice ? '' : '<label class="field">Payment<select name="payment"><option value="cash">Bayad na</option><option value="credit">Utang</option></select></label>') +
    '<div id="cash-field">' + field('Cash received (optional)','cash',amountAttrs) + '</div>' +
    '<div id="customer-field" hidden>' + field('Customer’s name','customer','maxlength="100"') + '</div>' +
    (practice ? '' : '<details class="optional"><summary>Change the price for this sale</summary>' + field('Price per piece (₱)','salePrice',amountAttrs) + '</details>') +
    '<div id="quote" class="quote" aria-live="polite"></div>';
}

function renderPicker() {
  const list = $('#picker-results');
  if (!list) return;
  const kind = editor.kind === 'pickSale' ? 'sale' : 'stock';
  const query = pickerSearch.trim().toLowerCase();
  const products = state.products.filter(p=>(kind === 'stock' || p.qty > 0) && (p.name.toLowerCase().includes(query) || p.barcode.includes(query)));
  list.innerHTML = products.length ? products.map(p=>'<button type="button" class="button outline picker-product" data-action="' + kind + '" data-id="' + p.id + '"><span>' + esc(p.name) + '</span><span>' + (kind === 'sale' ? peso(p.price) : p.qty + ' pcs') + '</span></button>').join('') : '<p class="help">No matching products available.</p><button type="button" class="text-button" data-action="add">Add a product</button>';
}

function openEditor(kind, id=null, barcode='', customer='') {
  const product = state.products.find(p => p.id === id);
  if (id && !product) return;
  editor = {kind,id,customer,price:product?.price};
  pickerSearch = '';
  $('#error').textContent = '';
  $('#submit').disabled = false;
  const titles = {add:'Add product',edit:'Edit product',stock:'Stock in',sale:'Record sale',scan:'Find by barcode',expense:'Record expense',restore:'Restore backup',pickSale:'Benta',pickStock:'Dagdag paninda',practice:'Practice sale',adjust:'Ayusin ang bilang',payment:'Record utang payment',profile:'Store details'};
  $('#dialog-title').textContent = titles[kind];
  $('#submit').textContent = {scan:'Find product',restore:'Replace records',sale:'Save sale',practice:'Finish practice'}[kind] || 'Save';
  $('#submit').hidden = ['pickSale','pickStock'].includes(kind);
  let fields = '';
  if (kind === 'add' || kind === 'edit') fields = itemForm(product,barcode);
  if (kind === 'scan') fields = cameraField('barcode','Barcode','barcode','',true) + '<p class="help">Photograph the printed bars, or type the numbers underneath.</p><div id="scan-result"></div>';
  if (kind === 'pickSale' || kind === 'pickStock') fields = '<div class="inline"><input id="picker-search" type="search" aria-label="Find a product" placeholder="Search product name"><button type="button" class="button outline" data-action="scan">' + icon('scan') + ' Scan</button></div><div id="picker-results" class="picker-results"></div>';
  if (kind === 'sale' || kind === 'practice') fields = saleForm(product || sample,kind === 'practice');
  if (kind === 'stock') {
    fields = '<p class="help">' + esc(product.name) + ' · ' + product.qty + ' pcs on hand</p>' +
      '<div class="field-grid">' +
      field('Number of packs or pieces','packs',qtyAttrs.replace('min="0"','min="1"'),1) +
      field('Pieces per pack','pieces',qtyAttrs.replace('min="0"','min="1"'),1) + '</div>' +
      field('Cost per pack or piece (₱)','amount',amountAttrs + ' required',product.costKnown === false ? '' : decimal(product.priceCost)) +
      '<div id="quote" class="quote"></div>';
  }
  if (kind === 'adjust') fields = '<p class="help">' + esc(product.name) + ' · ' + product.qty + ' pcs on hand</p>' +
    field('Actual pieces on hand','qty',qtyAttrs,product.qty) +
    '<label class="field">Reason<select name="reason"><option>Stock count correction</option><option>Damaged or expired</option><option>Household use</option><option>Other</option></select></label>';
  if (kind === 'payment') {
    const account = balances(state.moves).find(a=>a.name === customer);
    fields = '<p class="help">' + esc(customer) + ' · ' + peso(account?.balance || 0) + ' still owed</p>' +
      field('Payment received (₱)','amount',amountAttrs + ' required');
  }
  if (kind === 'expense') fields = field('Expense description','name','maxlength="100" required') + field('Amount (₱)','amount',amountAttrs + ' required');
  if (kind === 'profile') {
    fields = field('Sari-sari store name','storeName','maxlength="60"',state.profile?.storeName) +
      field('Owner’s name (optional)','ownerName','maxlength="60"',state.profile?.ownerName) +
      '<p class="help">These names appear on your dashboard and are saved on this device.</p>';
  }
  if (kind === 'restore') fields = '<p class="help">Restoring will replace this device’s current products, transactions, and store details. Download a backup first if you want to keep them.</p>';
  $('#fields').innerHTML = fields;
  updateQuote();
  renderPicker();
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
  if (editor.kind === 'stock') {
    const packs = Number(form.elements.packs.value);
    const pieces = Number(form.elements.pieces.value);
    box.textContent = packs * pieces + ' pieces · Total ' + peso(packs * toCents(form.elements.amount.value));
    return;
  }
  if (editor.kind === 'sale' || editor.kind === 'practice') {
    const credit = form.elements.payment?.value === 'credit';
    $('#cash-field').hidden = credit;
    $('#customer-field').hidden = !credit;
    form.elements.customer.required = credit;
    const price = form.elements.salePrice?.value ? toCents(form.elements.salePrice.value) : editor.price ?? sample.price;
    const cost = price * Number(form.elements.qty.value);
    const paid = form.elements.cash.value ? toCents(form.elements.cash.value) : null;
    box.textContent = 'Total ' + peso(cost) + (!credit && paid !== null ? ' · ' + (paid >= cost ? 'Sukli ' + peso(paid-cost) : 'Short by ' + peso(cost-paid)) : '');
    return;
  }
  const offer = quote();
  if (!offer) {
    box.textContent = 'Enter your cost and target markup to get a suggested price.';
    return;
  }
  const {cost,market,suggested} = offer;
  const price = form.elements.price.value === '' ? null : toCents(form.elements.price.value);
  const margin = price === null ? '' : '<p>Markup at selling price ' + (cost ? (((price-cost)/cost)*100).toFixed(1) + '%' : '—') + ' · ' + peso(price-cost) + ' difference from unit cost</p>';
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
  if (data.profile !== undefined && (!data.profile ||
      typeof data.profile.storeName !== 'string' || data.profile.storeName.length > 60 ||
      typeof data.profile.ownerName !== 'string' || data.profile.ownerName.length > 60)) return false;
  const ids = new Set(), codes = new Set();
  for (const p of data.products) {
    if (!p || !idValid(p.id) || ids.has(p.id) || !nameValid(p.name) || !categories.includes(p.category) || !barcodeValid(p.barcode) || (p.barcode && codes.has(barcodeKey(p.barcode)))) return false;
    if (!numeric(p.qty,limits.qty) || !numeric(p.low,limits.qty) || !numeric(p.value,limits.qty*limits.cents) || (!p.qty && p.value) || !numeric(p.price,limits.cents) || !numeric(p.priceCost,limits.cents) || (p.market !== null && !numeric(p.market,limits.cents)) || (p.costKnown !== undefined && typeof p.costKnown !== 'boolean') || !Number.isFinite(p.markup) || p.markup < 0 || p.markup > 1000) return false;
    ids.add(p.id);
    if (p.barcode) codes.add(barcodeKey(p.barcode));
  }
  return data.moves.every(m => m && ['opening','stock','sale','expense','adjust','payment'].includes(m.kind) && nameValid(m.name) && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) && numeric(m.qty,limits.qty) && numeric(m.amount,limits.qty*limits.cents) && numeric(m.cost,limits.qty*limits.cents) &&
    (m.customer === undefined || m.customer === null || nameValid(m.customer)) &&
    (m.productId === undefined || idValid(m.productId)) &&
    (m.id === undefined || idValid(m.id)) &&
    (m.costPending === undefined || typeof m.costPending === 'boolean'));
}

function move(next,kind,name,qty,amount,cost=0,details={}) {
  const id = crypto.randomUUID();
  next.moves.push({id,kind,name,qty,amount,cost,at:new Date().toISOString(),...details});
  return id;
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
    if (product) {
      Object.assign(product,fields);
      if (product.costKnown === false && val('cost') !== '') {
        const cost = toCents(val('cost'));
        product.costKnown = true;
        product.priceCost = cost;
        product.value = cost * product.qty;
        for (const entry of next.moves) {
          if (entry.productId !== product.id || !entry.costPending) continue;
          entry.cost = cost * entry.qty;
          if (entry.kind === 'opening') entry.amount = entry.cost;
          entry.costPending = false;
        }
      }
    } else {
      const qty = Number(val('qty')), priceCost = toCents(val('cost'));
      const id = crypto.randomUUID(), costKnown = val('cost') !== '';
      next.products.push({id,qty,value:qty*priceCost,priceCost,costKnown,...fields});
      if (qty) move(next,'opening',name,qty,qty*priceCost,qty*priceCost,{productId:id,costPending:!costKnown});
    }
  } else if (info.kind === 'sale') {
    const qty = Number(val('qty'));
    if (!Number.isInteger(qty) || qty < 1) throw new Error('Enter a positive whole number of pieces.');
    if (qty > product.qty) throw new Error('Only ' + product.qty + ' pieces are available.');
    if (product.price !== info.price) throw new Error('The price changed. Close this sale and reopen it to see the new price.');
    const price = val('salePrice') ? toCents(val('salePrice')) : product.price;
    const amount = price * qty;
    const customer = val('payment') === 'credit' ? val('customer') : null;
    if (customer !== null && !nameValid(customer)) throw new Error('Enter the customer’s name for utang.');
    const paid = val('cash') ? toCents(val('cash')) : amount;
    if (!customer && paid < amount) throw new Error('Cash received is less than the sale total.');
    const cost = Math.round(product.value / product.qty * qty);
    product.value -= cost;
    product.qty -= qty;
    const id = move(next,'sale',product.name,qty,amount,cost,{productId:product.id,customer,costPending:product.costKnown === false});
    return {id,change:customer ? 0 : paid-amount,credit:Boolean(customer)};
  } else if (info.kind === 'stock') {
    const packs = Number(val('packs')), pieces = Number(val('pieces'));
    const qty = packs * pieces, cost = packs * toCents(val('amount'));
    if (!Number.isInteger(packs) || !Number.isInteger(pieces) || packs < 1 || pieces < 1) throw new Error('Enter whole numbers above zero for packs and pieces.');
    if (product.costKnown === false && (product.qty || next.moves.some(m=>m.productId === product.id && m.kind === 'sale' && m.costPending))) throw new Error('Enter the previous unit cost in Edit product before adding this purchase.');
    product.qty += qty;
    product.value += cost;
    product.priceCost = Math.round(cost / qty);
    product.costKnown = true;
    move(next,'stock',product.name,qty,cost);
  } else if (info.kind === 'adjust') {
    const qty = Number(val('qty'));
    if (!numeric(qty,limits.qty) || qty === product.qty) throw new Error('Enter a different whole number of pieces.');
    const amount = Math.abs(qty-product.qty);
    const direction = qty < product.qty ? 'removed' : 'added';
    const unitCost = product.qty ? product.value / product.qty : product.priceCost;
    const value = Math.round(unitCost * amount);
    product.value += qty < product.qty ? -value : value;
    product.qty = qty;
    move(next,'adjust',(direction === 'removed' ? 'Removed · ' : 'Added · ') + (product.name + ' · ' + val('reason')).slice(0,90),amount,0);
  } else if (info.kind === 'payment') {
    const balance = balances(next.moves).find(a=>a.name === info.customer)?.balance || 0;
    const amount = toCents(val('amount'));
    if (amount <= 0 || amount > balance) throw new Error('Enter a positive amount up to ' + peso(balance) + '.');
    move(next,'payment',info.customer,0,amount,0,{customer:info.customer});
  } else if (info.kind === 'expense') {
    const amount = toCents(val('amount'));
    if (!nameValid(val('name')) || amount <= 0) throw new Error('Enter an expense description and an amount above zero.');
    move(next,'expense',val('name'),0,amount);
  } else if (info.kind === 'profile') {
    next.profile = {storeName:val('storeName'),ownerName:val('ownerName')};
  } else if (info.kind === 'restore') {
    if (info.backup.profile) next.profile = info.backup.profile;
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
$('#practice').addEventListener('click',() => openEditor('practice'));
$('#profile').addEventListener('click',() => openEditor('profile'));
$('#close').addEventListener('click',() => dialog.close());

document.body.addEventListener('click',event => {
  const button = event.target.closest('button');
  if (!button) return;
  const {action,id,barcode,photo,usePrice,step,customer} = button.dataset;
  if (action === 'shopping') {
    location.hash = '#shopping';
  } else if (action) {
    openEditor(action,id,barcode,customer);
  } else if (step) {
    const qty = form.elements.qty;
    qty.value = Math.max(1,Math.min(Number(qty.max),Number(qty.value)+Number(step)));
    updateQuote();
  } else if (photo) {
    form.querySelector('[data-file="' + photo + '"]').click();
  } else if (usePrice != null) {
    form.elements.price.value = decimal(Number(usePrice));
    updateQuote();
    form.elements.price.focus();
  }
});

form.addEventListener('input',event => {
  if (event.target.id === 'picker-search') {
    pickerSearch = event.target.value;
    renderPicker();
  }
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
  if (info.kind === 'practice') {
    const total = sample.price * Number(form.elements.qty.value);
    const cash = form.elements.cash.value ? toCents(form.elements.cash.value) : total;
    if (cash < total) { $('#error').textContent = 'Cash received is less than the sale total.'; return; }
    dialog.close();
    notify('Practice complete · Sukli ' + peso(cash-total));
    return;
  }
  const data = new FormData(form);
  $('#submit').disabled = true;
  try {
    let receipt;
    await change(next => { receipt = applyEntry(next,info,data); });
    if (editor === info) dialog.close();
    if (receipt) {
      const message = receipt.credit ? 'Utang recorded.' : 'Sale saved · Sukli ' + peso(receipt.change);
      notify(message,receipt.id);
    } else {
      notify({add:'Product added.',edit:'Product updated.',stock:'Stock added.',expense:'Expense recorded.',restore:'Store records restored.',adjust:'Stock count corrected.',payment:'Payment recorded.',profile:'Store details saved.'}[info.kind]);
    }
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
$('#backup').addEventListener('click',async () => {
  try {
    await ready;
    const data = JSON.stringify(preferences ? state : read(),null,2);
    const filename = 'tindahand-backup.json';
    if (native) {
      const filesystem = native.Plugins.Filesystem;
      const share = native.Plugins.Share;
      const {uri} = await filesystem.writeFile({path:filename,data,directory:'CACHE',encoding:'utf8'});
      await share.share({title:'TindaHand backup',files:[uri],dialogTitle:'Save TindaHand backup'});
      return;
    }
    const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  } catch (error) {
    if (!/cancel/i.test(error.message)) notify('Could not export the backup. Please try again.');
  }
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
$('#undo').addEventListener('click',async () => {
  const id = undoSaleId;
  if (!id) return;
  $('#undo').disabled = true;
  try {
    await change(next => {
      const sale = next.moves.at(-1);
      if (sale?.kind !== 'sale' || sale.id !== id) throw new Error('A newer transaction was saved. This sale can no longer be undone here.');
      const product = next.products.find(p=>p.id === sale.productId);
      if (!product) throw new Error('This product no longer exists.');
      product.qty += sale.qty;
      product.value += sale.cost;
      next.moves.pop();
    });
    notify('Sale undone. Stock restored.');
  } catch (error) { notify(error.message); }
  finally { $('#undo').disabled = false; }
});

window.addEventListener('hashchange',render);
window.addEventListener('storage',event => {
  if (!preferences && (event.key === storage || event.key === null)) {
    state = read();
    render();
  }
});
document.addEventListener('visibilitychange',() => { if (!document.hidden && !dialog.open) render(); });
const ready = loadNativeStore();
if (native) {
  $('#backup').textContent = 'Share backup';
  ready.then(render).catch(() => notify('Saved store records could not be loaded. Restart TindaHand to retry.'));
} else {
  render();
}

if (!native && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
