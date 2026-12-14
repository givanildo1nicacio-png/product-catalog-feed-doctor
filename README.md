# Product Catalog Feed Doctor for Google and Meta

Check and clean your product catalog **before** sending it to Google Merchant Center or Meta (Facebook/Instagram Shops): missing required fields, invalid GTIN/EAN check digits, duplicate IDs and GTINs, Brazilian price formats, availability/condition mapping and URL format checks — each problem with a plain-language fix suggestion in Portuguese.

No scraping, no login, no paid APIs. **Image and product URLs are only checked for format; they are never fetched.**

*Revisor de catálogo de produtos para Google e Meta: aponta o que falta ou está errado no feed antes da reprovação. Resumo em português no final desta página.*

## What it does

For every product you get one dataset row with:

- **Cleaned, feed-ready fields**: `id`, trimmed `title`/`description`, numeric `price` plus `priceFormatted` (e.g. `"1299.90 BRL"`) and `priceDisplay` (e.g. `"R$ 1.299,90"`), `salePrice` likewise, digits-only `gtin`, `brand`, `mpn`, `imageLink`, `link`, `availability` mapped to `in_stock` / `out_of_stock` / `preorder` / `backorder`, `condition` mapped to `new` / `refurbished` / `used`, `googleProductCategory`, `productType`.
- **GTIN validation**: GTIN-8/12/13/14 length and GS1 check digit. A missing GTIN is a warning (not fatal) when brand is present; missing both brand and GTIN is an error.
- **Duplicate detection**: duplicate `id` and duplicate `gtin` across the catalog are flagged on every copy.
- **Missing required fields** list: `id`, `title`, `description`, `link`, `imageLink`, `price`, `availability`, `condition`, `brand/gtin`.
- **Title checks**: Google's 150-character limit (error above it), too-short warning, all-caps warning.
- **URL format checks**: valid `http(s)` URL required; `http://` gets an https-preferred warning. URLs are **never fetched** — a well-formatted URL can still be broken or point to the wrong page.
- **`issues[]`** per product: `{ field, severity: "error" | "warning", message, suggestion }` with message and suggestion in PT-BR, plus `ready` (true when there are no errors), `errorCount`, `warningCount` and a 0–100 `score`.

A `SUMMARY` (also stored as `OUTPUT`) key-value JSON reports `total`, `readyCount`, `notReadyCount`, issue tallies by field and by severity, duplicate counts, the cap flag and plain-language findings.

## Input

Provide `products` (JSON array) **and/or** `csvText` (CSV with a header row). If both are given, the rows are combined. Field names are tolerant PT/EN aliases (case, accents, spaces and underscores are ignored):

| Feed field | Accepted names |
| --- | --- |
| `id` | `id`, `sku`, `codigo`, `code`, `productId`, `ref`, `referencia` |
| `title` | `title`, `titulo`, `nome`, `name`, `produto` |
| `description` | `description`, `descricao`, `desc` |
| `price` | `price`, `preco`, `valor` — number or text: `1299.90`, `1299,90`, `R$ 1.299,90`, `1,299.90` |
| `salePrice` | `salePrice`, `precoPromocional`, `precoPromo` |
| `gtin` | `gtin`, `ean`, `codigoBarras`, `barcode`, `upc` |
| `brand` / `mpn` | `brand`/`marca` · `mpn`/`codigoFabricante`/`modelo` |
| `imageLink` | `imageLink`, `imagem`, `foto`, `image`, `imageUrl` |
| `link` | `link`, `url`, `productUrl` |
| `availability` | `availability`, `disponibilidade`, `estoque` — values: `em estoque`, `disponível`, `sim`, `esgotado`, `sem estoque`, `não`, `pré-venda`, `sob encomenda`, `in_stock`, `out_of_stock`, `preorder`, `backorder`, or a stock quantity |
| `condition` | `condition`, `condicao` — values: `novo`, `usado`, `recondicionado`, `new`, `used`, `refurbished` |
| `googleProductCategory` | `googleProductCategory`, `categoria`, `category` |
| `productType` | `productType`, `tipoProduto`, `tipo` |

Optional `currency` (ISO 4217, default `BRL`) controls the formatted price; prices are formatted, never converted.

**CSV**: comma or semicolon separator is auto-detected (Brazilian Excel exports use semicolons), quoted fields and embedded newlines are supported.

**Cap**: at most **10,000 products** are checked per run. If you send more, only the first 10,000 are checked and charged; the summary sets `truncated: true` and `droppedCount` so you know how many were left out. Split larger catalogs into parts.

### Example input (synthetic)

```json
{
  "products": [
    {
      "sku": "CAM-001",
      "titulo": "Camiseta Básica Algodão Masculina Preta Tamanho M",
      "descricao": "Camiseta básica de algodão penteado, gola redonda, modelagem regular.",
      "preco": "R$ 79,90",
      "precoPromocional": "59,90",
      "ean": "4006381333931",
      "marca": "Marca Exemplo",
      "imagem": "https://loja-exemplo.com.br/imagens/cam-001.jpg",
      "url": "https://loja-exemplo.com.br/produtos/cam-001",
      "estoque": "em estoque",
      "condicao": "novo",
      "categoria": "Vestuário e acessórios > Roupas > Camisetas",
      "tipoProduto": "Vestuário > Camisetas"
    }
  ],
  "currency": "BRL"
}
```

Or as CSV text:

```csv
sku;titulo;descricao;preco;ean;marca;imagem;url;estoque;condicao
CAM-001;"Camiseta Básica; Preta";Camiseta de algodão;"R$ 79,90";4006381333931;Marca Exemplo;https://loja-exemplo.com.br/cam.jpg;https://loja-exemplo.com.br/cam-001;em estoque;novo
```

## Output

Dataset rows (one per product, downloadable as JSON/CSV/Excel) and a `SUMMARY`/`OUTPUT` JSON. Example row (synthetic, trimmed):

```json
{
  "index": 1,
  "id": "CAM-001",
  "title": "Camiseta Básica Algodão Masculina Preta Tamanho M",
  "titleLength": 48,
  "price": 79.9,
  "priceFormatted": "79.90 BRL",
  "priceDisplay": "R$ 79,90",
  "salePrice": 59.9,
  "salePriceFormatted": "59.90 BRL",
  "gtin": "4006381333931",
  "gtinValid": true,
  "brand": "Marca Exemplo",
  "availability": "in_stock",
  "condition": "new",
  "duplicateId": false,
  "duplicateGtin": false,
  "missingRequiredFields": [],
  "issues": [],
  "errorCount": 0,
  "warningCount": 0,
  "ready": true,
  "score": 100
}
```

Example summary (synthetic):

```json
{
  "total": 3,
  "readyCount": 1,
  "notReadyCount": 2,
  "issueTallyBySeverity": { "error": 3, "warning": 5 },
  "issueTallyByField": { "gtin": 2, "description": 1, "brand": 1 },
  "chargeableCount": 3,
  "findings": ["1 de 3 produtos estão prontos para o feed (sem erros); 2 precisam de correção."]
}
```

## Pricing

Pay per event: **US$3.00 per 1,000 products checked** (US$0.003 per product, event `product-checked`), plus the standard Actor start fee. A 2,000-product catalog costs about US$6.00. Empty or unparseable input checks zero products and is not charged; products beyond the 10,000 cap are not checked and not charged.

## Honest limits

- **Format checks only.** URLs are never fetched, so this does not verify that a link opens, that an image loads, or that prices match your store page.
- **No guarantee of approval.** Passing these checks does not guarantee Google Merchant Center or Meta will approve the products — their policies also cover landing pages, shipping/tax settings, image quality, prohibited content and more.
- GTIN validation checks length and check digit only; it cannot tell whether the code really belongs to that product. Never invent a GTIN.
- Price parsing handles common pt-BR/en formats; ambiguous values (e.g. `1.299`) are read as pt-BR thousands. Check `price`/`priceFormatted` in the output before publishing the feed.
- Category values are passed through as given; the Actor does not validate them against Google's taxonomy list.
- The cleaned output is a starting point for your feed, not a ready-to-upload XML/CSV feed file by itself.

---

## Resumo em português

**Revisor de catálogo de produtos para Google e Meta.** Você envia sua lista de produtos (JSON ou CSV, com nomes em português ou inglês) e recebe, produto por produto:

- campos limpos e prontos para o feed (preço formatado tipo `1299.90 BRL`, disponibilidade e condição traduzidas para os valores do Google/Meta);
- erros que reprovam o produto: campo obrigatório faltando, código de barras (GTIN/EAN) com dígito verificador errado, ID ou GTIN duplicado, título acima de 150 caracteres, link malformado;
- avisos e sugestões de correção em português, com nota de 0 a 100 e o selo `ready` (pronto) quando não há erros.

Não entra na sua loja, não baixa imagens e não acessa os links — só confere o formato. Passar aqui **não garante** aprovação no Google/Meta, mas evita os erros mais comuns de catálogo. Preço: **US$ 3,00 a cada 1.000 produtos verificados**; entrada vazia não é cobrada e o limite é de 10.000 produtos por execução.
