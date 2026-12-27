import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { pullAll } from "../sync";

/**
 * Penarikan bertahap (`pullAll`) saat satu tabel berisi lebih dari satu halaman.
 * Regresi: kursor dulu hanya disimpan ke Dexie, tidak ke variabel loop, sehingga halaman
 * pertama diminta tanpa henti dan tabel berikutnya tidak pernah ditarik.
 */
const PAGE = 500; // = PULL_PAGE di sync.ts
const PROFILE = "11111111-1111-4111-8111-111111111111";

type Row = Record<string, unknown> & { updated_at: string };

const server = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  requests: [] as { table: string; cursor: string }[],
}));

// Meniru query di pullTable: filter profil, updated_at > kursor, urut naik, dibatasi limit.
vi.mock("../supabase", () => ({
  getSupabase: () => ({
    from(table: string) {
      const eq: [string, unknown][] = [];
      let cursor = "";
      const query = {
        select: () => query,
        eq: (col: string, value: unknown) => { eq.push([col, value]); return query; },
        gt: (_col: string, value: string) => { cursor = value; return query; },
        order: () => query,
        limit: async (n: number) => {
          server.requests.push({ table, cursor });
          // rem darurat: loop tanpa akhir harus menjadi test gagal, bukan test yang menggantung
          if (requestsFor(table).length > 10) throw new Error(`terlalu banyak permintaan: ${table}`);
          const data = (server.tables[table] ?? [])
            .filter((r) => eq.every(([col, v]) => r[col] === v) && r.updated_at > cursor)
            .sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1))
            .slice(0, n);
          return { data, error: null };
        },
      };
      return query;
    },
  }),
}));

const requestsFor = (table: string) => server.requests.filter((r) => r.table === table);
const at = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString();

const hydrationRows = (count: number, from = 0): Row[] =>
  Array.from({ length: count }, (_, k) => {
    const i = from + k;
    return {
      client_id: `air-${i}`, profile_id: PROFILE, beverage: "water", volume_ml: 250,
      logged_at: at(i), deleted_at: null, updated_at: at(i),
    };
  });

beforeEach(async () => {
  vi.stubGlobal("navigator", { onLine: true });
  server.tables = {};
  server.requests = [];
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.meta.put({ key: "profileId", value: PROFILE });
});

describe("pullAll — lebih dari satu halaman", () => {
  it("menarik seluruh baris, lalu lanjut ke tabel berikutnya", async () => {
    server.tables.hydration_logs = hydrationRows(1203);
    server.tables.weight_logs = [{
      client_id: "berat-1", profile_id: PROFILE, weight_kg: 70,
      logged_at: at(0), deleted_at: null, updated_at: at(0),
    }];

    await pullAll();

    expect(await db.hydration_logs.count()).toBe(1203);
    expect(requestsFor("hydration_logs")).toHaveLength(3); // 500 + 500 + 203
    expect(await db.weight_logs.count()).toBe(1);
  });

  it("berhenti saat jumlah baris tepat satu halaman", async () => {
    server.tables.hydration_logs = hydrationRows(PAGE);

    await pullAll();

    expect(await db.hydration_logs.count()).toBe(PAGE);
    expect(requestsFor("hydration_logs")).toHaveLength(2); // halaman penuh + halaman kosong
  });

  it("penarikan berikutnya hanya meminta baris baru", async () => {
    server.tables.hydration_logs = hydrationRows(1203);
    await pullAll();
    server.requests = [];
    server.tables.hydration_logs.push(...hydrationRows(2, 1203));

    await pullAll();

    expect(requestsFor("hydration_logs")).toEqual([{ table: "hydration_logs", cursor: at(1202) }]);
    expect(await db.hydration_logs.count()).toBe(1205);
  });

  it("tidak menimpa catatan yang masih antre dikirim, juga di halaman kedua", async () => {
    server.tables.hydration_logs = hydrationRows(700);
    await db.hydration_logs.put({
      clientId: "air-600", profileId: PROFILE, beverage: "tea", volumeMl: 999,
      loggedAt: at(600), deletedAt: null,
    });
    await db.outbox.add({ table: "hydration_logs", clientId: "air-600", attempts: 0, queuedAt: at(600) });

    await pullAll();

    expect(await db.hydration_logs.get("air-600")).toMatchObject({ beverage: "tea", volumeMl: 999 });
    expect(await db.hydration_logs.count()).toBe(700);
  });
});
