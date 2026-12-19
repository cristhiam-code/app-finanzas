const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const context = { globalThis: null };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, "js/core/credit-engine.js"), "utf8"), context);
const fixtures = JSON.parse(fs.readFileSync(path.join(root, "supabase/tests/credit-validation-fixtures.json"), "utf8"));

test("el motor de créditos sigue produciendo los cronogramas que valida el servidor", () => {
  assert.ok(fixtures.length >= 20);
  for (const { contract, schedule } of fixtures) {
    assert.deepEqual(
      JSON.parse(JSON.stringify(context.CreditEngine.generateSchedule(contract))), schedule,
      "El motor cambió: actualiza la validación SQL (supabase/migrations/*credit_schedule_server_validation*) y estos ejemplos.",
    );
  }
});

test("la migración conecta el validador a las tres funciones de créditos", () => {
  const sql = fs.readFileSync(path.join(root, "supabase/migrations/20261219101636_credit_schedule_server_validation.sql"), "utf8");
  for (const name of ["create_credit_contract(jsonb,jsonb,boolean,uuid)", "update_credit_contract_without_payments(uuid,jsonb,jsonb,uuid)", "record_credit_payment(uuid,date,bigint,text,jsonb,boolean,bigint,text,jsonb,uuid)"]) {
    assert.ok(sql.includes(name), name);
  }
  assert.match(sql, /credit_validate_schedule\(p_credit, p_schedule\)/);
  assert.match(sql, /credit_validate_recast\(p_credit_id, v_owner_id/);
  assert.match(sql, /revoke all on function public\.credit_validate_schedule\(jsonb, jsonb\) from public, anon, authenticated/);
});
