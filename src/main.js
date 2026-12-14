import { Actor } from 'apify';
import { checkCatalog } from './doctor.js';

await Actor.init();
const input = (await Actor.getInput()) ?? {};
const { rows, summary } = checkCatalog(input);

await Actor.pushData(rows);
await Actor.setValue('SUMMARY', summary);
await Actor.setValue('OUTPUT', summary);

// Monetization (see README "Pricing"): this Actor charges a custom
// pay-per-event event named "product-checked" (US$0.003 per event =
// US$3.00 per 1,000 products checked), defined in the Apify monetization
// wizard. One event per product actually checked (cap 10,000 per run).
// Charging happens after the data is saved; empty/unparseable input yields
// chargeableCount = 0 and is free.
if (summary.chargeableCount > 0) {
  try {
    await Actor.charge({ eventName: 'product-checked', count: summary.chargeableCount });
  } catch (error) {
    // No price configured yet (e.g. private development runs): keep the run
    // successful, but make the missing billing visible in the log.
    console.warn(`Charging skipped: ${error?.message ?? error}`);
  }
}

console.log(
  `Checked ${summary.total} products: ${summary.readyCount} ready, ` +
  `${summary.notReadyCount} need fixes` +
  (summary.truncated ? ` (${summary.droppedCount} over the cap, not checked)` : ''),
);
await Actor.exit();
