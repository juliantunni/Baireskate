import { bigint, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { GraffitiStroke, PlayerProfile, WearMark } from "@/lib/legacy/types";

/** One row (id 1): the park's revision counter and the floor's picture. */
export const parkMeta = pgTable("park_meta", {
  id: integer("id").primaryKey(),
  rev: bigint("rev", { mode: "number" }).notNull().default(1),
  graffitiClearedRev: bigint("graffiti_cleared_rev", { mode: "number" }).notNull().default(0),
  wearEpoch: integer("wear_epoch").notNull().default(1),
  wearUpto: bigint("wear_upto", { mode: "number" }).notNull().default(0),
  wearNextSeq: bigint("wear_next_seq", { mode: "number" }).notNull().default(1),
  wearBase: text("wear_base"),
});

/** Graffiti; `rev` is the park revision that added it (clients ask for what's newer). */
export const parkStrokes = pgTable("park_strokes", {
  id: text("id").primaryKey(),
  rev: bigint("rev", { mode: "number" }).notNull(),
  author: text("author").notNull().default(""),
  at: bigint("at", { mode: "number" }).notNull(),
  data: jsonb("data").$type<GraffitiStroke>().notNull(),
});

/** Graffiti erased, and at which revision (so clients that had it drop it). */
export const parkErased = pgTable("park_erased", {
  id: text("id").primaryKey(),
  rev: bigint("rev", { mode: "number" }).notNull(),
});

/** Wear marks after the floor's picture, replayed in `seq` order. */
export const parkWearMarks = pgTable("park_wear_marks", {
  seq: bigint("seq", { mode: "number" }).primaryKey(),
  data: jsonb("data").$type<Omit<WearMark, "seq">>().notNull(),
});

export const parkProfiles = pgTable("park_profiles", {
  id: text("id").primaryKey(),
  data: jsonb("data").$type<PlayerProfile>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
