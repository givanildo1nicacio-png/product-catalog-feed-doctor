import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCatalog,
  parsePrice,
  formatPriceFeed,
  formatPriceDisplay,
  mapAvailability,
  mapCondition,
  checkUrl,
  MAX_PRODUCTS,
} from '../src/doctor.js';

const GOOD = {
  sku: 'CAM-001',
  titulo: 'Camiseta Básica Algodão Masculina Preta Tamanho M',
  descricao: 'Camiseta básica de algodão penteado, gola redonda, modelagem regular.',
  preco: 'R$ 79,90',
  precoPromocional: '59,90',
  ean: '4006381333931',
  marca: 'Marca Exemplo',
  imagem: 'https://loja-exemplo.com.br/imagens/cam-001.jpg',
  url: 'https://loja-exemplo.com.br/produtos/cam-001',
  estoque: 'em estoque',
  condicao: 'novo',
  categoria: 'Vestuário e acessórios > Roupas > Camisetas',
  tipoProduto: 'Vestuário > Camisetas',
};

test('price parsing: pt-BR and en variants', () => {
  assert.equal(parsePrice('R$ 1.299,90'), 1299.9);
  assert.equal(parsePrice('1299,90'), 1299.9);
  assert.equal(parsePrice('1,299.90'), 1299.9);
  assert.equal(parsePrice('1299.90'), 1299.9);
  assert.equal(parsePrice('1.299'), 1299);
  assert.equal(parsePrice('49,90'), 49.9);
  assert.equal(parsePrice('R$49,9'), 49.9);
  assert.equal(parsePrice(49.9), 49.9);
  assert.equal(parsePrice(100), 100);
  assert.equal(parsePrice('abc'), null);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice(null), null);
  assert.equal(parsePrice(undefined), null);
});

test('price formatting: feed and pt-BR display', () => {
  assert.equal(formatPriceFeed(1299.9, 'BRL'), '1299.90 BRL');
  assert.equal(formatPriceDisplay(1299.9, 'BRL'), 'R$ 1.299,90');
  assert.equal(formatPriceDisplay(59.9, 'BRL'), 'R$ 59,90');
  assert.equal(formatPriceFeed(null, 'BRL'), null);
});

test('a complete product is ready with cleaned feed fields', () => {
  const { rows, summary } = checkCatalog({ products: [GOOD] });
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.id, 'CAM-001');
  assert.equal(row.price, 79.9);
  assert.equal(row.priceFormatted, '79.90 BRL');
  assert.equal(row.priceDisplay, 'R$ 79,90');
  assert.equal(row.salePrice, 59.9);
  assert.equal(row.salePriceFormatted, '59.90 BRL');
  assert.equal(row.gtin, '4006381333931');
  assert.equal(row.gtinValid, true);
  assert.equal(row.availability, 'in_stock');
  assert.equal(row.condition, 'new');
  assert.deepEqual(row.missingRequiredFields, []);
  assert.equal(row.errorCount, 0);
  assert.equal(row.ready, true);
  assert.equal(row.score, 100);
  assert.equal(summary.total, 1);
  assert.equal(summary.readyCount, 1);
  assert.equal(summary.notReadyCount, 0);
  assert.equal(summary.chargeableCount, 1);
});

test('PT/EN aliases and English field names both resolve', () => {
  const english = {
    id: 'TEN-010',
    title: 'Tênis de Corrida Leve Unissex Azul Número 40',
    description: 'Tênis de corrida com cabedal em mesh respirável e solado em EVA.',
    price: 299.9,
    gtin: '4006381333931',
    brand: 'Marca Exemplo',
    imageLink: 'https://loja-exemplo.com.br/imagens/ten-010.jpg',
    link: 'https://loja-exemplo.com.br/produtos/ten-010',
    availability: 'in_stock',
    condition: 'new',
    googleProductCategory: 'Calçados',
    productType: 'Calçados > Tênis',
  };
  const { rows } = checkCatalog({ products: [english] });
  assert.equal(rows[0].ready, true);
  assert.equal(rows[0].priceFormatted, '299.90 BRL');
});

test('missing required fields -> not ready, listed, with PT-BR issues', () => {
  const { rows, summary } = checkCatalog({ products: [{ titulo: 'Produto sem quase nada aqui' }] });
  const row = rows[0];
  assert.equal(row.ready, false);
  for (const field of ['id', 'description', 'link', 'imageLink', 'price', 'availability', 'condition', 'brand/gtin']) {
    assert.ok(row.missingRequiredFields.includes(field), `expected ${field} missing`);
  }
  assert.ok(row.issues.length >= 8);
  assert.ok(row.issues.every((i) => i.field && i.message && i.suggestion));
  assert.ok(row.issues.some((i) => i.severity === 'error'));
  assert.equal(summary.notReadyCount, 1);
  assert.equal(summary.issueTallyBySeverity.error, row.errorCount);
  assert.ok(summary.issueTallyByField.price >= 1);
});

test('duplicate id and duplicate GTIN are flagged as errors on all copies', () => {
  const { rows, summary } = checkCatalog({ products: [GOOD, { ...GOOD }] });
  assert.equal(rows[0].duplicateId, true);
  assert.equal(rows[1].duplicateId, true);
  assert.equal(rows[0].duplicateGtin, true);
  assert.equal(rows[1].duplicateGtin, true);
  assert.equal(rows[0].ready, false);
  assert.equal(rows[1].ready, false);
  assert.ok(rows[0].issues.some((i) => i.field === 'id' && i.severity === 'error'));
  assert.ok(rows[0].issues.some((i) => i.field === 'gtin' && i.severity === 'error'));
  assert.equal(summary.duplicateIdCount, 2);
  assert.equal(summary.duplicateGtinCount, 2);
});

test('invalid GTIN check digit is an error; missing GTIN with brand is only a warning', () => {
  const bad = checkCatalog({ products: [{ ...GOOD, ean: '4006381333932' }] }).rows[0];
  assert.equal(bad.gtinValid, false);
  assert.equal(bad.ready, false);
  assert.ok(bad.issues.some((i) => i.field === 'gtin' && i.severity === 'error'));

  const { ean, ...noGtin } = GOOD;
  const missing = checkCatalog({ products: [noGtin] }).rows[0];
  assert.equal(missing.gtin, null);
  assert.equal(missing.gtinValid, null);
  assert.equal(missing.ready, true); // brand present: warning only
  assert.ok(missing.issues.some((i) => i.field === 'gtin' && i.severity === 'warning'));
  assert.ok(!missing.missingRequiredFields.includes('brand/gtin'));
});

test('availability mapping PT/EN', () => {
  assert.equal(mapAvailability('em estoque'), 'in_stock');
  assert.equal(mapAvailability('disponível'), 'in_stock');
  assert.equal(mapAvailability('sim'), 'in_stock');
  assert.equal(mapAvailability('in_stock'), 'in_stock');
  assert.equal(mapAvailability('in stock'), 'in_stock');
  assert.equal(mapAvailability('esgotado'), 'out_of_stock');
  assert.equal(mapAvailability('sem estoque'), 'out_of_stock');
  assert.equal(mapAvailability('não'), 'out_of_stock');
  assert.equal(mapAvailability('out_of_stock'), 'out_of_stock');
  assert.equal(mapAvailability('pré-venda'), 'preorder');
  assert.equal(mapAvailability('preorder'), 'preorder');
  assert.equal(mapAvailability('sob encomenda'), 'backorder');
  assert.equal(mapAvailability('backorder'), 'backorder');
  assert.equal(mapAvailability(12), 'in_stock');
  assert.equal(mapAvailability(0), 'out_of_stock');
  assert.equal(mapAvailability(true), 'in_stock');
  assert.equal(mapAvailability('talvez'), null);
  assert.equal(mapAvailability(''), null);
});

test('condition mapping PT/EN', () => {
  assert.equal(mapCondition('novo'), 'new');
  assert.equal(mapCondition('new'), 'new');
  assert.equal(mapCondition('usado'), 'used');
  assert.equal(mapCondition('used'), 'used');
  assert.equal(mapCondition('recondicionado'), 'refurbished');
  assert.equal(mapCondition('refurbished'), 'refurbished');
  assert.equal(mapCondition('quebrado'), null);
  assert.equal(mapCondition(''), null);
});

test('unknown availability/condition values are errors, not guesses', () => {
  const row = checkCatalog({ products: [{ ...GOOD, estoque: 'talvez', condicao: 'mais ou menos' }] }).rows[0];
  assert.equal(row.availability, null);
  assert.equal(row.condition, null);
  assert.equal(row.ready, false);
  assert.ok(row.issues.some((i) => i.field === 'availability' && i.severity === 'error'));
  assert.ok(row.issues.some((i) => i.field === 'condition' && i.severity === 'error'));
});

test('title length flags: over 150 is an error, too short is a warning', () => {
  const long = checkCatalog({ products: [{ ...GOOD, titulo: 'Camiseta '.repeat(30).trim() }] }).rows[0];
  assert.ok(long.titleLength > 150);
  assert.equal(long.ready, false);
  assert.ok(long.issues.some((i) => i.field === 'title' && i.severity === 'error'));

  const short = checkCatalog({ products: [{ ...GOOD, titulo: 'Camiseta' }] }).rows[0];
  assert.equal(short.titleLength, 8);
  assert.ok(short.issues.some((i) => i.field === 'title' && i.severity === 'warning'));
});

test('URL format checks: invalid is an error, http is a warning, nothing is fetched', () => {
  assert.deepEqual(checkUrl('https://loja.com.br/produto'), { valid: true, https: true, reason: 'ok' });
  assert.equal(checkUrl('http://loja.com.br/produto').https, false);
  assert.equal(checkUrl('loja.com.br/produto').valid, false);
  assert.equal(checkUrl('não é url').valid, false);
  assert.equal(checkUrl('').reason, 'empty');

  const bad = checkCatalog({ products: [{ ...GOOD, url: 'sualoja/produto' }] }).rows[0];
  assert.equal(bad.ready, false);
  assert.ok(bad.issues.some((i) => i.field === 'link' && i.severity === 'error'));

  const http = checkCatalog({ products: [{ ...GOOD, imagem: 'http://loja-exemplo.com.br/imagens/cam-001.jpg' }] }).rows[0];
  assert.ok(http.issues.some((i) => i.field === 'imageLink' && i.severity === 'warning'));
});

test('sale price at or above full price is a warning; zero price is an error', () => {
  const promo = checkCatalog({ products: [{ ...GOOD, precoPromocional: '89,90' }] }).rows[0];
  assert.ok(promo.issues.some((i) => i.field === 'salePrice' && i.severity === 'warning'));

  const zero = checkCatalog({ products: [{ ...GOOD, preco: '0,00' }] }).rows[0];
  assert.equal(zero.ready, false);
  assert.ok(zero.issues.some((i) => i.field === 'price' && i.severity === 'error'));
});

test('currency defaults to BRL and can be overridden', () => {
  assert.equal(checkCatalog({ products: [GOOD] }).rows[0].priceFormatted, '79.90 BRL');
  const usd = checkCatalog({ products: [GOOD], currency: 'usd' });
  assert.equal(usd.rows[0].priceFormatted, '79.90 USD');
  assert.equal(usd.summary.currency, 'USD');
});

test('chargeable count equals products checked; empty/unparseable input is zero', () => {
  assert.equal(checkCatalog({ products: [GOOD, { ...GOOD, sku: 'CAM-002', ean: '' }] }).summary.chargeableCount, 2);
  for (const input of [{}, { products: [] }, { csvText: '' }, { csvText: 'lixo sem cabecalho util' }, null, undefined]) {
    const { rows, summary } = checkCatalog(input ?? {});
    assert.equal(rows.length, 0);
    assert.equal(summary.total, 0);
    assert.equal(summary.chargeableCount, 0);
  }
});

test('cap: more than 10,000 products are truncated, flagged and not charged', () => {
  const many = Array.from({ length: MAX_PRODUCTS + 5 }, (_, i) => ({ ...GOOD, sku: `SKU-${i}`, ean: '' }));
  const { rows, summary } = checkCatalog({ products: many });
  assert.equal(rows.length, MAX_PRODUCTS);
  assert.equal(summary.inputCount, MAX_PRODUCTS + 5);
  assert.equal(summary.truncated, true);
  assert.equal(summary.droppedCount, 5);
  assert.equal(summary.chargeableCount, MAX_PRODUCTS);
  assert.ok(summary.parseWarnings.some((w) => w.includes(String(MAX_PRODUCTS))));
});

test('products and csvText combine', () => {
  const csvText = [
    'sku;titulo;descricao;preco;ean;marca;imagem;url;estoque;condicao;categoria;tipoProduto',
    'CSV-1;Produto Vindo do CSV Teste;Descrição do produto vindo do CSV aqui.;"R$ 10,00";4006381333931;Marca Exemplo;https://loja-exemplo.com.br/i.jpg;https://loja-exemplo.com.br/p;em estoque;novo;Categoria;Tipo',
  ].join('\n');
  const { rows, summary } = checkCatalog({ products: [GOOD], csvText });
  assert.equal(rows.length, 2);
  assert.equal(summary.chargeableCount, 2);
  // Same GTIN in both rows -> duplicate GTIN error on both.
  assert.equal(rows[0].duplicateGtin, true);
  assert.equal(rows[1].id, 'CSV-1');
  assert.equal(rows[1].price, 10);
});
