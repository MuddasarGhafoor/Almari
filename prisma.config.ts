import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // Changing tables needs a connection of its own, not one shared through the pool.
  datasource: { url: process.env.DIRECT_URL },
});
