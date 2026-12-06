import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { replayConfig } from "./config";

const runtime = globalThis as typeof globalThis & { creditosDb?: PrismaClient };
export function database() {
  return runtime.creditosDb ??= new PrismaClient({
    adapter: new PrismaPg({
      connectionString: replayConfig().DATABASE_URL,
      max: 4,
      connectionTimeoutMillis: 15_000,
      idleTimeoutMillis: 10_000,
    }),
  });
}
