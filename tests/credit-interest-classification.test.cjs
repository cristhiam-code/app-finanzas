const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('la migración clasifica contratos existentes como estimados y exige soporte al confirmar', () => {
  const sql = read('supabase/migrations/20261127000100_credit_interest_classification.sql');
  assert.match(sql, /interest_status text not null default 'estimated'/);
  assert.match(sql, /interest_evidence text not null default ''/);
  assert.match(sql, /interest_status <> 'confirmed' or length\(btrim\(interest_evidence\)\) > 0/);
  assert.match(sql, /create_credit_contract_with_interest_classification/);
  assert.match(sql, /public\.create_credit_contract\(\s*p_credit,/);
  assert.doesNotMatch(sql, /p_credit\s*-\s*'interest_status'/);
  assert.match(sql, /auth\.uid\(\)/);
  assert.match(sql, /revoke all .* from public, anon/);
  assert.match(sql, /grant execute .* to authenticated/);
});

test('la creación de créditos transmite y valida la clasificación documental', () => {
  const ui = read('js/features/credits.js');
  const db = read('js/data/supabase.js');
  assert.match(ui, /name="interest_status"/);
  assert.match(ui, /name="interest_evidence"/);
  assert.match(ui, /interestStatus === "confirmed" && !interestEvidence/);
  assert.match(ui, /interest_status: interestStatus/);
  assert.match(ui, /interest_evidence: interestEvidence/);
  assert.match(ui, /row\.interest_status === "confirmed"/);
  assert.match(db, /create_credit_contract_with_interest_classification/);
});

test('informes y recordatorios muestran la diferencia entre estimado y confirmado', () => {
  const reports = read('js/features/reports.js');
  const reminders = read('js/features/payment-reminders.js');
  assert.match(reports, /Intereses con soporte registrado/);
  assert.match(reports, /Intereses estimados o sin verificar/);
  assert.match(reminders, /Interés confirmado · soporte registrado/);
  assert.match(reminders, /Interés estimado · pendiente de verificación/);
});


test('los recordatorios integran cuotas de créditos y evitan duplicar deudas migradas', () => {
  const reminders = read('js/features/payment-reminders.js');
  const credits = read('js/features/credits.js');
  assert.match(reminders, /function reminderList\(ds\)/);
  assert.match(reminders, /linkedLegacyIds/);
  assert.match(reminders, /CreditModule\.reminders\(\)/);
  assert.match(reminders, /data-a=\"\$\{r\.kind === \"credit\" \? \"creditPayment\"/);
  assert.match(credits, /function reminders\(\)/);
  assert.match(credits, /CreditEngine\.installmentState\(installment, allocations, asOfDate\)/);
  assert.match(credits, /sourceLegacyDebtId: row\.source_legacy_debt_id/);
});

test('la restauración conserva clasificación y soporte, con compatibilidad para respaldos antiguos', () => {
  const sql = read('supabase/migrations/20261127000200_restore_credit_interest_classification.sql');
  assert.match(sql, /interest_status, interest_evidence/);
  assert.match(sql, /coalesce\(x\.interest_status, 'estimated'\)/);
  assert.match(sql, /coalesce\(x\.interest_evidence, ''\)/);
});
