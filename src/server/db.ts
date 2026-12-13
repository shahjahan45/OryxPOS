import postgres from "postgres";

declare global {
  var __posSql: postgres.Sql | undefined;
}

function create() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return postgres(url, {
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idle_timeout: 30,
    types: {
      // bigint ids fit safely in JS numbers for this application
      int8: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      // numeric -> JS number (values are NUMERIC(18,4); rounding handled in domain layer)
      numeric: { to: 1700, from: [1700], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
    },
    transform: { undefined: null },
    onnotice: () => {},
  });
}

export const sql: postgres.Sql = globalThis.__posSql ?? (globalThis.__posSql = create());
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Tx = postgres.TransactionSql<any> | postgres.Sql<any>;
