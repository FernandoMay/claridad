// Demo de un comando, sin servidor ni red: corre el Worker real contra un D1
// en memoria (Miniflare), simula la ingesta de varias fuentes con un duplicado,
// procesa el contenido y muestra el briefing diario resultante.
//
// Ejecutar: npm run demo
import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";

const MF = new Miniflare({
  workers: [{
    config: {
      name: "claridad",
      compatibilityDate: "2026-10-01",
      compatibilityFlags: ["nodejs_compat"],
      manifest: {
        mainModule: "worker.js",
        modules: {
          "worker.js": { type: "esm", contents: readFileSync("./worker.js", "utf8") }
        }
      },
      env: { DB: { type: "d1", id: "demo-db" } }
    }
  }]
});

const env = await MF.getBindings("claridad");

// Migración desde base limpia (mismo aplanado que usan los tests).
for (const file of ["./schema.sql", "./seed.sql"]) {
  const sql = readFileSync(file, "utf8");
  const statements = sql
    .split(";\n")
    .map(s => s.split("\n").filter(l => !l.trim().startsWith("--")).join(" ").trim())
    .filter(Boolean);
  for (const stmt of statements) {
    await env.DB.exec(stmt);
  }
}

const worker = (await import("../worker.js")).default;
const call = async (path, init = {}) => {
  const res = await worker.fetch(new Request(`http://localhost:8787${path}`, init), env, null);
  return { status: res.status, data: await res.json().catch(() => null) };
};
const post = (body) => ({
  method: "POST",
  headers: { Origin: "http://localhost:8787", "Content-Type": "application/json" },
  body: JSON.stringify(body)
});

console.log("\n== 1. Tres fuentes envían contenido (una con lenguaje de urgencia) ==");
const items = [
  { external_id: "demo-boe-1", source_slug: "boe", source_name: "BOE", source_category: "primaria", source_rigor: 100, title: "Alerta urgente: real decreto de emergencia aprobado", summary: "El BOE publica un real decreto de emergencia con efectos inmediatos.", published_at: new Date().toISOString() },
  { external_id: "demo-ep-1", source_slug: "el-pais", source_name: "El País", source_category: "agencia", source_rigor: 90, title: "El mercado reacciona al decreto", summary: "Análisis del impacto económico del decreto." },
  { external_id: "demo-fc-1", source_slug: "fact-check-mx", source_name: "Fact Check MX", source_category: "fact-check", source_rigor: 95, title: "Verificación: cifras del decreto", summary: "Las cifras citadas son correctas según datos oficiales." }
];
let r = await call("/api/content/ingest", post({ items }));
console.log("ingest:", r.status, JSON.stringify(r.data.summary ?? r.data));

console.log("\n== 2. Duplicado exacto (mismo external_id) ==");
r = await call("/api/content/ingest", post({ items: [items[0]] }));
console.log("ingest duplicado:", r.status, JSON.stringify(r.data.summary ?? r.data));

console.log("\n== 3. Procesar pendientes (prioridad automática + trazabilidad) ==");
const pending = await call("/api/content/pending", { headers: { Origin: "http://localhost:8787" } });
const pendingItems = Array.isArray(pending.data) ? pending.data : pending.data.items || pending.data.pending || [];
for (const item of pendingItems) {
  const pr = await call(`/api/content/process/${item.id}`, { method: "POST", headers: { Origin: "http://localhost:8787" } });
  console.log(`process ${item.external_id ?? item.id} ->`, pr.status, JSON.stringify(pr.data));
}

console.log("\n== 4. Briefing diario ==");
const briefing = await call("/api/briefing");
for (const section of briefing.data.sections) {
  console.log(`\n[${section.label}]`);
  for (const t of section.topics) {
    console.log(`  • ${t.title}  (prioridad ${t.priority}${t.dedup_count ? `, ${t.dedup_count} duplicado(s)` : ""})`);
    if (t.priority_reason) console.log(`      razón: ${t.priority_reason}`);
    for (const f of t.facts) console.log(`      hecho [${f.origin ?? "manual"}]: ${f.label} (confianza ${f.confidence ?? "n/d"})`);
    for (const s of t.sources) console.log(`      fuente: ${s.name} (${s.category}, rigor ${s.rigor})`);
  }
}
console.log("\n== JSON completo ==");
console.log(JSON.stringify(briefing.data, null, 2));

await MF.dispose();
