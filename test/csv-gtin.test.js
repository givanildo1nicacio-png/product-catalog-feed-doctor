import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/csv.js';
import { cleanGtin, validateGtin } from '../src/gtin.js';
import { checkCatalog } from '../src/doctor.js';

test('GTIN: known valid EAN-13 passes, mutated last digit fails', () => {
  assert.deepEqual(validateGtin('4006381333931'), { gtin: '4006381333931', valid: true, reason: 'ok' });
  const mutated = validateGtin('4006381333932');
  assert.equal(mutated.valid, false);
  assert.equal(mutated.reason, 'bad-check-digit');
});

test('GTIN: cleaning, lengths 8/12/13/14, bad length and empty', () => {
  assert.equal(cleanGtin('4006 3813-3393 1'), '4006381333931');
  assert.equal(validateGtin('96385074').valid, true); // GTIN-8 example
  assert.equal(validateGtin('036000291452').valid, true); // GTIN-12 / UPC-A example
  assert.equal(validateGtin('12345').reason, 'bad-length');
  assert.equal(validateGtin('').reason, 'empty');
  assert.equal(validateGtin(null).reason, 'empty');
});

test('CSV: semicolon delimiter with quoted fields containing separators', () => {
  const csvText = [
    'sku;titulo;descricao;preco;estoque;condicao',
    'CAM-001;"Camiseta Básica; Preta";"Algodão ""penteado"" premium";"R$ 79,90";em estoque;novo',
    'CAM-002;Camiseta Branca;Descrição simples do produto;"R$ 69,90";esgotado;novo',
  ].join('\n');
  const { records, delimiter } = parseCsv(csvText);
  assert.equal(delimiter, ';');
  assert.equal(records.length, 2);
  assert.equal(records[0].titulo, 'Camiseta Básica; Preta');
  assert.equal(records[0].descricao, 'Algodão "penteado" premium');
  assert.equal(records[0].preco, 'R$ 79,90');
});

test('CSV: comma delimiter, CRLF, BOM and blank lines', () => {
  const csvText = '\uFEFFid,title,price\r\nA-1,"Widget, Large","1,299.90"\r\n\r\nA-2,Widget Small,10.50\r\n';
  const { records, delimiter } = parseCsv(csvText);
  assert.equal(delimiter, ',');
  assert.equal(records.length, 2);
  assert.equal(records[0].title, 'Widget, Large');
  assert.equal(records[1].id, 'A-2');
});

test('CSV: quoted field with embedded newline', () => {
  const csvText = 'sku;descricao\nA-1;"linha um\nlinha dois"\nA-2;simples';
  const { records } = parseCsv(csvText);
  assert.equal(records.length, 2);
  assert.equal(records[0].descricao, 'linha um\nlinha dois');
});

test('CSV: empty and header-only input yield zero records without throwing', () => {
  assert.equal(parseCsv('').records.length, 0);
  assert.equal(parseCsv('sku;titulo').records.length, 0);
  assert.equal(parseCsv(null).records.length, 0);
});

test('CSV end-to-end through checkCatalog (semicolon + quoted + pt-BR price)', () => {
  const csvText = [
    'sku;titulo;descricao;preco;ean;marca;imagem;url;estoque;condicao;categoria;tipoProduto',
    'CAM-001;"Camiseta Básica; Preta Tamanho M";Camiseta de algodão penteado gola redonda.;"R$ 1.299,90";4006381333931;Marca Exemplo;https://loja-exemplo.com.br/cam.jpg;https://loja-exemplo.com.br/cam-001;disponível;novo;Vestuário;Camisetas',
  ].join('\n');
  const { rows, summary } = checkCatalog({ csvText });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'Camiseta Básica; Preta Tamanho M');
  assert.equal(rows[0].price, 1299.9);
  assert.equal(rows[0].priceFormatted, '1299.90 BRL');
  assert.equal(rows[0].priceDisplay, 'R$ 1.299,90');
  assert.equal(rows[0].availability, 'in_stock');
  assert.equal(rows[0].ready, true);
  assert.equal(summary.chargeableCount, 1);
});
