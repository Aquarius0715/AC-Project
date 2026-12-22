// The AI explanation of the monitoring data (IR1064): what the browser asks /bff/explain for and what it answers, checked
// with Zod on both sides. The browser names only what to explain; the server reads the data itself.
import { z } from "@ac/web/lib/zod";

const instant = z.iso.datetime({ offset: true });

const unit = z.strictObject({ kind: z.literal("unit"), unitId: z.uuid() });

/** What HQ asks for: one unit, or the Overview of a period and scope. */
export const hqExplainSchema = z.discriminatedUnion("kind", [
  unit,
  z.strictObject({ kind: z.literal("overview"), from: instant, to: instant, customerId: z.uuid().nullable(), propertyId: z.uuid().nullable() }),
]);
export type HqExplain = z.infer<typeof hqExplainSchema>;

/** What a customer asks for (IR1065): one of their units, or their home page's period and selection. */
export const customerExplainSchema = z.discriminatedUnion("kind", [
  unit,
  z.strictObject({ kind: z.literal("home"), period: z.enum(["today", "7d", "30d"]), propertyId: z.uuid().nullable(), unitId: z.uuid().nullable() }),
]);
export type CustomerExplain = z.infer<typeof customerExplainSchema>;

/** What the model writes. The same shape is sent to it as the JSON schema of its answer (explain.ts). */
export const explanationSchema = z.object({
  summary: z.string().min(1), now: z.string(), changes: z.string(), attention: z.array(z.string()), limits: z.array(z.string()),
});
export type Explanation = z.infer<typeof explanationSchema>;

/** The answer of /bff/explain: the explanation, the time of its data, and its figures that are not in that data. */
export const explainedSchema = z.object({ explanation: explanationSchema, asOf: z.string(), unverified: z.array(z.string()) });
export type Explained = z.infer<typeof explainedSchema>;
