import { sql } from "drizzle-orm";
import { check, date, foreignKey, index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { auctionGrades } from "./auction-grades";
import { factories } from "./factories";
import { users } from "./users";

export const teaStockReports = pgTable("tea_stock_reports", {
  id: uuid("id").primaryKey(),
  factoryId: uuid("factory_id").notNull().references(() => factories.id),
  grade: text("grade").notNull(),
  quantityKg: numeric("quantity_kg", { precision: 10, scale: 2 }).notNull(),
  reportedBy: uuid("reported_by").notNull(),
  reportedAt: timestamp("reported_at", { withTimezone: true }).notNull().defaultNow(),
  reportedDate: date("reported_date").generatedAlwaysAs(sql`(reported_at AT TIME ZONE 'Asia/Colombo')::date`),
}, (t) => [
  index("idx_tea_stock_reports_factory_time").on(t.factoryId, t.reportedAt),
  foreignKey({ columns: [t.factoryId, t.grade], foreignColumns: [auctionGrades.factoryId, auctionGrades.code] }).onUpdate("cascade"),
  foreignKey({ columns: [t.factoryId, t.reportedBy], foreignColumns: [users.factoryId, users.id] }),
  check("tea_stock_reports_quantity", sql`${t.quantityKg} >= 0 and ${t.quantityKg} < 100000000`),
]);
