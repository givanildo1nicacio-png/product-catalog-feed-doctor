// Product Catalog Feed Doctor — pure logic.
// Checks and cleans a product catalog for Google Merchant Center / Meta
// catalog feeds. Deterministic, no scraping, no login, no network calls:
// image/link URLs are only checked for FORMAT, never fetched.

import { parseCsv } from './csv.js';
import { cleanGtin, validateGtin } from './gtin.js';

export const MAX_PRODUCTS = 10000;
export const TITLE_MAX_LENGTH = 150; // Google Merchant Center title limit.
export const TITLE_MIN_LENGTH = 10;
export const DESCRIPTION_MAX_LENGTH = 5000; // Google description limit.
export const ID_MAX_LENGTH = 50; // Google id limit.

// Tolerant PT/EN field aliases. Keys are compared after normalising case,
// accents, spaces, underscores and hyphens, so "Preço Promocional",
// "preco_promocional" and "salePrice" all resolve.
const FIELD_ALIASES = {
  id: ['id', 'sku', 'codigo', 'code', 'productId', 'itemId', 'ref', 'referencia'],
  title: ['title', 'titulo', 'nome', 'name', 'produto', 'productName'],
  description: ['description', 'descricao', 'desc', 'detalhes'],
  price: ['price', 'preco', 'valor', 'precoCheio', 'precoOriginal'],
  salePrice: ['salePrice', 'precoPromocional', 'precoPromo', 'precoComDesconto', 'promocao'],
  gtin: ['gtin', 'ean', 'codigoBarras', 'codigoDeBarras', 'barcode', 'upc', 'isbn'],
  brand: ['brand', 'marca', 'fabricante'],
  mpn: ['mpn', 'codigoFabricante', 'modelo', 'partNumber'],
  imageLink: ['imageLink', 'imagem', 'foto', 'image', 'imageUrl', 'urlImagem', 'linkImagem'],
  link: ['link', 'url', 'productUrl', 'urlProduto', 'linkProduto'],
  availability: ['availability', 'disponibilidade', 'estoque', 'stock', 'disponivel'],
  condition: ['condition', 'condicao', 'estado'],
  googleProductCategory: ['googleProductCategory', 'categoria', 'category', 'googleCategory', 'categoriaGoogle'],
  productType: ['productType', 'tipoProduto', 'tipo', 'type'],
};

function normalizeKey(key) {
  return String(key)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const ALIAS_TO_FIELD = new Map();
for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(normalizeKey(alias), field);
}

/** Map a raw product object (any alias spellings) to canonical fields. */
export function normalizeProduct(raw) {
  const product = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return product;
  for (const [key, value] of Object.entries(raw)) {
    const field = ALIAS_TO_FIELD.get(normalizeKey(key));
    // First non-empty value wins, so a canonical field is not overwritten
    // by a later empty alias.
    if (field && (product[field] === undefined || product[field] === '' || product[field] === null)) {
      product[field] = value;
    }
  }
  return product;
}

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

/**
 * Parse a price from pt-BR / en formats and plain numbers.
 * "R$ 1.299,90" -> 1299.9 | "1299,90" -> 1299.9 | "1,299.90" -> 1299.9
 * "1299.90" -> 1299.9 | "1.299" -> 1299 (pt-BR thousands) | 49.9 -> 49.9
 * Returns a number rounded to 2 decimals, or null when unparseable.
 */
export function parsePrice(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  }
  let text = String(value)
    .replace(/R\$|US\$|\$|€|BRL|USD|EUR/gi, '')
    .replace(/[\s\u00A0]/g, '')
    .trim();
  if (!text || !/^-?[\d.,]+$/.test(text)) return null;

  const hasDot = text.includes('.');
  const hasComma = text.includes(',');
  if (hasDot && hasComma) {
    // The last separator is the decimal one; the other is thousands.
    if (text.lastIndexOf(',') > text.lastIndexOf('.')) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = text.split(',');
    // "1,299,900" (repeated groups of 3) is thousands; "1299,90" is decimal.
    if (parts.length > 2 && parts.slice(1).every((p) => p.length === 3)) {
      text = parts.join('');
    } else if (parts.length === 2) {
      text = `${parts[0]}.${parts[1]}`;
    } else {
      return null;
    }
  } else if (hasDot) {
    // "1.299" / "1.299.900" are pt-BR thousands; "1299.90" is decimal.
    if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  }
  const number = Number(text);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : null;
}

const CURRENCY_SYMBOLS = { BRL: 'R$', USD: 'US$', EUR: '€', GBP: '£' };

function groupPtBr(value) {
  const [integer, decimals] = value.toFixed(2).split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${grouped},${decimals}`;
}

/** Feed format, e.g. "1299.90 BRL". */
export function formatPriceFeed(value, currency = 'BRL') {
  if (value === null || value === undefined) return null;
  return `${value.toFixed(2)} ${currency}`;
}

/** Human pt-BR display, e.g. "R$ 1.299,90". */
export function formatPriceDisplay(value, currency = 'BRL') {
  if (value === null || value === undefined) return null;
  const symbol = CURRENCY_SYMBOLS[currency] ?? currency;
  const sign = value < 0 ? '-' : '';
  return `${sign}${symbol} ${groupPtBr(Math.abs(value))}`;
}

function normalizeValue(value) {
  return cleanText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const AVAILABILITY_MAP = new Map([
  ...['in stock', 'instock', 'available', 'em estoque', 'disponivel', 'sim', 'yes', 'true', '1', 'estoque', 'tem estoque', 'pronta entrega'].map((v) => [v, 'in_stock']),
  ...['out of stock', 'outofstock', 'unavailable', 'esgotado', 'sem estoque', 'nao', 'no', 'false', '0', 'indisponivel', 'fora de estoque', 'sem disponibilidade'].map((v) => [v, 'out_of_stock']),
  ...['preorder', 'pre order', 'pre venda', 'prevenda', 'pre lancamento'].map((v) => [v, 'preorder']),
  ...['backorder', 'back order', 'sob encomenda', 'em reposicao', 'reposicao'].map((v) => [v, 'backorder']),
]);

/**
 * Map availability (PT/EN, sim/não, stock quantity) to the feed values
 * in_stock | out_of_stock | preorder | backorder. Null when unknown/empty.
 */
export function mapAvailability(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return value ? 'in_stock' : 'out_of_stock';
  if (typeof value === 'number') return value > 0 ? 'in_stock' : 'out_of_stock';
  const normalized = normalizeValue(value);
  if (AVAILABILITY_MAP.has(normalized)) return AVAILABILITY_MAP.get(normalized);
  // A plain stock quantity written as text, e.g. estoque: "12".
  if (/^\d+$/.test(normalized)) return Number(normalized) > 0 ? 'in_stock' : 'out_of_stock';
  return null;
}

const CONDITION_MAP = new Map([
  ...['new', 'novo', 'nova'].map((v) => [v, 'new']),
  ...['used', 'usado', 'usada', 'seminovo', 'semi novo'].map((v) => [v, 'used']),
  ...['refurbished', 'recondicionado', 'recondicionada', 'remanufaturado'].map((v) => [v, 'refurbished']),
]);

/** Map condition (PT/EN) to new | refurbished | used. Null when unknown/empty. */
export function mapCondition(value) {
  if (value === null || value === undefined || value === '') return null;
  return CONDITION_MAP.get(normalizeValue(value)) ?? null;
}

/**
 * Format-only URL check (never fetches the URL).
 * Returns { valid, https, reason } with reason 'ok' | 'empty' | 'invalid' | 'bad-protocol'.
 */
export function checkUrl(value) {
  const text = cleanText(value);
  if (!text) return { valid: false, https: false, reason: 'empty' };
  let url;
  try {
    url = new URL(text);
  } catch {
    return { valid: false, https: false, reason: 'invalid' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { valid: false, https: false, reason: 'bad-protocol' };
  }
  if (!url.hostname.includes('.')) return { valid: false, https: false, reason: 'invalid' };
  return { valid: true, https: url.protocol === 'https:', reason: 'ok' };
}

function issue(field, severity, message, suggestion) {
  return { field, severity, message, suggestion };
}

function checkProduct(rawProduct, index, currency, duplicateIds, duplicateGtins) {
  const p = normalizeProduct(rawProduct);
  const issues = [];
  const missingRequiredFields = [];

  const id = cleanText(p.id);
  const title = cleanText(p.title);
  const description = cleanText(p.description);
  const brand = cleanText(p.brand);
  const mpn = cleanText(p.mpn);
  const imageLink = cleanText(p.imageLink);
  const link = cleanText(p.link);
  const googleProductCategory = cleanText(p.googleProductCategory);
  const productType = cleanText(p.productType);
  const price = parsePrice(p.price);
  const salePrice = parsePrice(p.salePrice);
  const gtinResult = validateGtin(p.gtin);
  const gtin = gtinResult.gtin;
  const availability = mapAvailability(p.availability);
  const condition = mapCondition(p.condition);

  // --- id ---
  if (!id) {
    missingRequiredFields.push('id');
    issues.push(issue('id', 'error', 'ID/SKU ausente.', 'Informe um código único e estável para o produto (ex.: o SKU da sua loja).'));
  } else {
    if (id.length > ID_MAX_LENGTH) {
      issues.push(issue('id', 'error', `ID com ${id.length} caracteres; o limite do Google é ${ID_MAX_LENGTH}.`, 'Encurte o ID mantendo-o único.'));
    }
    if (/\s/.test(id)) {
      issues.push(issue('id', 'warning', 'ID contém espaços.', 'Prefira IDs sem espaços (ex.: use hífen ou sublinhado).'));
    }
    if (duplicateIds.has(id)) {
      issues.push(issue('id', 'error', `ID duplicado no catálogo: "${id}".`, 'Cada produto/variante precisa de um ID único; corrija os duplicados.'));
    }
  }

  // --- title ---
  if (!title) {
    missingRequiredFields.push('title');
    issues.push(issue('title', 'error', 'Título ausente.', 'Informe um título claro com marca, produto e característica principal.'));
  } else {
    if (title.length > TITLE_MAX_LENGTH) {
      issues.push(issue('title', 'error', `Título com ${title.length} caracteres; o limite do Google é ${TITLE_MAX_LENGTH}.`, 'Encurte o título para até 150 caracteres, mantendo as palavras mais importantes no início.'));
    } else if (title.length < TITLE_MIN_LENGTH) {
      issues.push(issue('title', 'warning', `Título muito curto (${title.length} caracteres).`, 'Descreva melhor: marca + produto + tamanho/cor/modelo ajudam na busca.'));
    }
    if (title.length >= 10 && title === title.toUpperCase() && /[A-ZÀ-Ú]/.test(title)) {
      issues.push(issue('title', 'warning', 'Título todo em maiúsculas.', 'Use maiúsculas só no início e em nomes próprios; caixa alta pode ser reprovada.'));
    }
  }

  // --- description ---
  if (!description) {
    missingRequiredFields.push('description');
    issues.push(issue('description', 'error', 'Descrição ausente.', 'Informe uma descrição do produto (uso, material, medidas, o que acompanha).'));
  } else {
    if (description.length > DESCRIPTION_MAX_LENGTH) {
      issues.push(issue('description', 'error', `Descrição com ${description.length} caracteres; o limite do Google é ${DESCRIPTION_MAX_LENGTH}.`, 'Resuma a descrição para até 5.000 caracteres.'));
    } else if (description.length < 20) {
      issues.push(issue('description', 'warning', 'Descrição muito curta.', 'Detalhe benefícios, material, medidas e conteúdo da embalagem.'));
    }
  }

  // --- link / imageLink (format only, never fetched) ---
  for (const [field, value, label] of [['link', link, 'Link do produto'], ['imageLink', imageLink, 'Link da imagem']]) {
    const check = checkUrl(value);
    if (check.reason === 'empty') {
      missingRequiredFields.push(field);
      issues.push(issue(field, 'error', `${label} ausente.`, field === 'link'
        ? 'Informe a URL da página do produto na sua loja.'
        : 'Informe a URL pública da imagem principal do produto.'));
    } else if (!check.valid) {
      issues.push(issue(field, 'error', `${label} não é uma URL válida: "${value}".`, 'Use uma URL completa começando com https:// (ex.: https://sualoja.com.br/produto).'));
    } else if (!check.https) {
      issues.push(issue(field, 'warning', `${label} usa http:// em vez de https://.`, 'Prefira https://; o Google/Meta podem recusar ou penalizar links sem certificado.'));
    }
  }
  if (link && imageLink && link === imageLink) {
    issues.push(issue('imageLink', 'warning', 'Link da imagem é igual ao link do produto.', 'A imagem deve apontar para o arquivo da foto, não para a página do produto.'));
  }
  if (imageLink && checkUrl(imageLink).valid && !/\.(jpe?g|png|gif|webp|bmp|tiff?)(\?|#|$)/i.test(imageLink)) {
    issues.push(issue('imageLink', 'warning', 'URL da imagem sem extensão de imagem reconhecida (.jpg, .png, .webp...).', 'Confira se a URL abre a foto do produto; alguns CDNs não usam extensão, mas vale verificar.'));
  }

  // --- price / salePrice ---
  if (price === null) {
    missingRequiredFields.push('price');
    issues.push(issue('price', 'error',
      cleanText(p.price) ? `Preço não reconhecido: "${cleanText(p.price)}".` : 'Preço ausente.',
      'Informe o preço como número ou texto (ex.: 1299.90, 1299,90 ou R$ 1.299,90).'));
  } else if (price <= 0) {
    issues.push(issue('price', 'error', 'Preço deve ser maior que zero.', 'Corrija o preço para o valor real de venda.'));
  }
  if (cleanText(p.salePrice) && salePrice === null) {
    issues.push(issue('salePrice', 'error', `Preço promocional não reconhecido: "${cleanText(p.salePrice)}".`, 'Informe o preço promocional no mesmo formato do preço (ex.: 999,90).'));
  } else if (salePrice !== null && salePrice <= 0) {
    issues.push(issue('salePrice', 'error', 'Preço promocional deve ser maior que zero.', 'Corrija ou remova o preço promocional.'));
  } else if (salePrice !== null && price !== null && salePrice >= price) {
    issues.push(issue('salePrice', 'warning', 'Preço promocional maior ou igual ao preço cheio.', 'O preço promocional deve ser menor que o preço cheio, ou remova a promoção.'));
  }

  // --- availability / condition ---
  if (availability === null) {
    if (cleanText(p.availability) === '' && typeof p.availability !== 'number' && typeof p.availability !== 'boolean') {
      missingRequiredFields.push('availability');
      issues.push(issue('availability', 'error', 'Disponibilidade ausente.', 'Informe: em estoque, esgotado, pré-venda ou sob encomenda.'));
    } else {
      issues.push(issue('availability', 'error', `Disponibilidade não reconhecida: "${cleanText(p.availability)}".`, 'Use um destes valores: em estoque, esgotado, pré-venda, sob encomenda (ou in_stock/out_of_stock/preorder/backorder).'));
    }
  }
  if (condition === null) {
    if (!cleanText(p.condition)) {
      missingRequiredFields.push('condition');
      issues.push(issue('condition', 'error', 'Condição ausente.', 'Informe: novo, usado ou recondicionado.'));
    } else {
      issues.push(issue('condition', 'error', `Condição não reconhecida: "${cleanText(p.condition)}".`, 'Use um destes valores: novo, usado ou recondicionado (ou new/used/refurbished).'));
    }
  }

  // --- brand / GTIN / MPN ---
  if (!gtin) {
    if (brand && mpn) {
      issues.push(issue('gtin', 'warning', 'GTIN (código de barras) ausente, mas marca e MPN foram informados.', 'Se o produto tiver código de barras, informe o GTIN/EAN; ele melhora a correspondência no Google/Meta.'));
    } else if (brand) {
      issues.push(issue('gtin', 'warning', 'GTIN (código de barras) ausente.', 'Informe o GTIN/EAN se existir; sem ele, informe também o MPN (código do fabricante) junto da marca.'));
    } else {
      issues.push(issue('gtin', 'warning', 'GTIN (código de barras) ausente e sem marca/MPN para compensar.', 'Informe o GTIN/EAN ou, se não houver, marca + MPN (código do fabricante).'));
    }
  } else if (!gtinResult.valid) {
    issues.push(issue('gtin', 'error',
      gtinResult.reason === 'bad-length'
        ? `GTIN com ${gtin.length} dígitos; o esperado é 8, 12, 13 ou 14 dígitos.`
        : 'GTIN com dígito verificador inválido (provável erro de digitação).',
      'Confira o código de barras na embalagem e corrija; não invente um GTIN.'));
  }
  if (gtin && duplicateGtins.has(gtin)) {
    issues.push(issue('gtin', 'error', `GTIN duplicado no catálogo: ${gtin}.`, 'Produtos diferentes não devem compartilhar o mesmo código de barras; confira as variantes.'));
  }
  if (!brand && !gtin) {
    missingRequiredFields.push('brand/gtin');
    issues.push(issue('brand', 'error', 'Marca e GTIN ausentes (é preciso pelo menos um dos dois).', 'Informe a marca do produto e, se houver, o GTIN/EAN.'));
  } else if (!brand) {
    issues.push(issue('brand', 'warning', 'Marca ausente.', 'Informe a marca; ela ajuda na aprovação e na busca, mesmo com GTIN.'));
  }

  // --- category / product type (recommended, not fatal) ---
  if (!googleProductCategory) {
    issues.push(issue('googleProductCategory', 'warning', 'Categoria do Google ausente.', 'Informe a categoria (texto da taxonomia do Google ou o código numérico) para classificar melhor o produto.'));
  }
  if (!productType) {
    issues.push(issue('productType', 'warning', 'Tipo de produto (productType) ausente.', 'Informe sua categoria interna (ex.: Vestuário > Camisetas).'));
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;
  const ready = errorCount === 0;
  const score = Math.max(0, 100 - errorCount * 25 - warningCount * 5);

  return {
    index: index + 1,
    id: id || null,
    title: title || null,
    titleLength: title.length,
    description: description || null,
    price,
    priceFormatted: formatPriceFeed(price, currency),
    priceDisplay: formatPriceDisplay(price, currency),
    salePrice,
    salePriceFormatted: formatPriceFeed(salePrice, currency),
    salePriceDisplay: formatPriceDisplay(salePrice, currency),
    currency,
    gtin: gtin || null,
    gtinValid: gtin ? gtinResult.valid : null,
    brand: brand || null,
    mpn: mpn || null,
    imageLink: imageLink || null,
    link: link || null,
    availability,
    condition,
    googleProductCategory: googleProductCategory || null,
    productType: productType || null,
    duplicateId: Boolean(id && duplicateIds.has(id)),
    duplicateGtin: Boolean(gtin && duplicateGtins.has(gtin)),
    missingRequiredFields,
    issues,
    errorCount,
    warningCount,
    ready,
    score,
  };
}

function countDuplicates(values) {
  const counts = new Map();
  for (const value of values) {
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([v]) => v));
}

/**
 * Check a whole catalog.
 * Input: { products?: array, csvText?: string, currency?: string (default BRL) }
 * Both products and csvText may be given; their rows are combined.
 * Cap: at most MAX_PRODUCTS (10,000) products are checked per run. Extra
 * products are NOT checked or charged; summary.truncated flags this and
 * summary.droppedCount says how many were left out.
 * Empty/unparseable input yields zero rows and chargeableCount = 0.
 */
export function checkCatalog(input = {}) {
  const currency = (cleanText(input?.currency) || 'BRL').toUpperCase();
  const parseWarnings = [];

  const fromArray = Array.isArray(input?.products) ? input.products : [];
  let fromCsv = [];
  if (typeof input?.csvText === 'string' && input.csvText.trim() !== '') {
    const parsed = parseCsv(input.csvText);
    fromCsv = parsed.records;
    parseWarnings.push(...parsed.warnings);
    if (fromCsv.length === 0 && fromArray.length === 0) {
      parseWarnings.push('Nenhum produto foi reconhecido no CSV. Confira o cabeçalho e o separador (vírgula ou ponto e vírgula).');
    }
  }

  const all = [...fromArray, ...fromCsv];
  const inputCount = all.length;
  const truncated = inputCount > MAX_PRODUCTS;
  const toCheck = truncated ? all.slice(0, MAX_PRODUCTS) : all;
  if (truncated) {
    parseWarnings.push(
      `Catálogo com ${inputCount} produtos acima do limite de ${MAX_PRODUCTS} por execução: ` +
      `apenas os primeiros ${MAX_PRODUCTS} foram verificados (${inputCount - MAX_PRODUCTS} ficaram de fora e não foram cobrados). ` +
      'Divida o catálogo em partes para verificar o restante.',
    );
  }

  const normalized = toCheck.map((raw) => normalizeProduct(raw));
  const duplicateIds = countDuplicates(normalized.map((p) => cleanText(p.id)));
  const duplicateGtins = countDuplicates(normalized.map((p) => cleanGtin(p.gtin)));

  const rows = toCheck.map((raw, i) => checkProduct(raw, i, currency, duplicateIds, duplicateGtins));

  const readyCount = rows.filter((r) => r.ready).length;
  const issueTallyByField = {};
  const issueTallyBySeverity = { error: 0, warning: 0 };
  const issueTallyByFieldAndSeverity = {};
  for (const row of rows) {
    for (const item of row.issues) {
      issueTallyByField[item.field] = (issueTallyByField[item.field] ?? 0) + 1;
      issueTallyBySeverity[item.severity] += 1;
      issueTallyByFieldAndSeverity[item.field] ??= { error: 0, warning: 0 };
      issueTallyByFieldAndSeverity[item.field][item.severity] += 1;
    }
  }

  const summary = {
    total: rows.length,
    totalProducts: rows.length,
    inputCount,
    readyCount,
    notReadyCount: rows.length - readyCount,
    readyPct: rows.length ? Math.round((readyCount / rows.length) * 1000) / 10 : 0,
    currency,
    cap: MAX_PRODUCTS,
    truncated,
    droppedCount: inputCount - rows.length,
    duplicateIdCount: rows.filter((r) => r.duplicateId).length,
    duplicateGtinCount: rows.filter((r) => r.duplicateGtin).length,
    issueTallyByField,
    issueTallyBySeverity,
    issueTallyByFieldAndSeverity,
    // One chargeable event per product actually checked; 0 on empty input.
    chargeableCount: rows.length,
    parseWarnings,
    findings: [],
  };

  if (rows.length === 0) {
    summary.findings.push('Nenhum produto foi reconhecido. Envie a lista em "products" ou o texto CSV em "csvText". Nada foi cobrado.');
  } else {
    summary.findings.push(
      `${readyCount} de ${rows.length} produtos estão prontos para o feed (sem erros); ${summary.notReadyCount} precisam de correção.`,
    );
    const topField = Object.entries(issueTallyByField).sort((a, b) => b[1] - a[1])[0];
    if (topField) {
      summary.findings.push(`Campo com mais problemas: ${topField[0]} (${topField[1]} ocorrências).`);
    }
    if (summary.duplicateIdCount > 0) {
      summary.findings.push(`${summary.duplicateIdCount} linhas têm ID duplicado.`);
    }
    if (truncated) {
      summary.findings.push(`Limite de ${MAX_PRODUCTS} produtos por execução atingido: ${summary.droppedCount} produtos ficaram de fora (sem cobrança).`);
    }
  }

  return { rows, summary };
}
