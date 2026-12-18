import { z } from "zod";
import { isValidYmd } from "@/lib/applications/dates";
import {
  APPLICATION_STATUSES,
  WORK_MODES,
  type ApplicationStatus,
  type WorkMode,
} from "@/lib/applications/statuses";
// Types only: content-store/schema pulls in server-only code.
import type { Issue, Validated } from "@/lib/content-store/schema";
import { RESUME_TYPES, type ResumeType } from "@/lib/resume-types";

// Validation and types for the private job-application tracker. Objects are
// strict, so a typo in a key is an error rather than silently dropped.

const text = z.string().trim().min(1, "must not be empty");
const date = z.string().refine(isValidYmd, "must be a real date written YYYY-MM-DD");

const fields = {
  company: text.pipe(z.string().max(200)),
  role: text.pipe(z.string().max(200)),
  status: z.enum(APPLICATION_STATUSES),
  dateApplied: date,
  deadline: date,
  url: z
    .string()
    .regex(/^https?:\/\/\S+$/, 'must start with "http://" or "https://"')
    .max(2000),
  location: text.pipe(z.string().max(200)),
  notes: text.pipe(z.string().max(10000)),
  resumeType: z.enum(RESUME_TYPES),
  resumeVersion: z.number().int().positive(),
  statusNote: z.string().trim().max(500),
  contact: text.pipe(z.string().max(300)),
  workMode: z.enum(WORK_MODES),
  payPackage: text.pipe(z.string().max(500)),
  appliedVia: text.pipe(z.string().max(200)),
  term: text.pipe(z.string().max(100)),
};

// status defaults to "applied" and dateApplied to today. A null dateApplied
// means the day isn't known; a saved job never has one.
export const createApplicationSchema = z
  .object({
    company: fields.company,
    role: fields.role,
    status: fields.status.optional(),
    dateApplied: fields.dateApplied.nullable().optional(),
    deadline: fields.deadline.optional(),
    url: fields.url.optional(),
    location: fields.location.optional(),
    notes: fields.notes.optional(),
    resumeType: fields.resumeType.optional(),
    resumeVersion: fields.resumeVersion.optional(),
    statusNote: fields.statusNote.optional(),
    contact: fields.contact.optional(),
    workMode: fields.workMode.optional(),
    payPackage: fields.payPackage.optional(),
    appliedVia: fields.appliedVia.optional(),
    term: fields.term.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === "saved" && data.dateApplied != null) {
      ctx.addIssue({
        code: "custom",
        path: ["dateApplied"],
        message: "a saved job has no applied date",
      });
    }
    if (data.resumeVersion !== undefined && data.resumeType === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["resumeVersion"],
        message: "needs resumeType too",
      });
    }
  });

// A partial change: only the keys sent are touched, and null clears an
// optional field. statusDate and statusNote describe a change of status.
export const updateApplicationSchema = z
  .object({
    company: fields.company.optional(),
    role: fields.role.optional(),
    status: fields.status.optional(),
    dateApplied: fields.dateApplied.nullable().optional(),
    deadline: fields.deadline.nullable().optional(),
    url: fields.url.nullable().optional(),
    location: fields.location.nullable().optional(),
    notes: fields.notes.nullable().optional(),
    resumeType: fields.resumeType.nullable().optional(),
    resumeVersion: fields.resumeVersion.nullable().optional(),
    statusDate: date.optional(),
    statusNote: fields.statusNote.optional(),
    contact: fields.contact.nullable().optional(),
    workMode: fields.workMode.nullable().optional(),
    payPackage: fields.payPackage.nullable().optional(),
    appliedVia: fields.appliedVia.nullable().optional(),
    term: fields.term.nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Object.values(data).every((value) => value === undefined)) {
      ctx.addIssue({ code: "custom", path: [], message: "send at least one field" });
    }
  });

export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;
export type UpdateApplicationInput = z.infer<typeof updateApplicationSchema>;

export type Application = {
  id: number;
  company: string;
  role: string;
  status: ApplicationStatus;
  dateApplied: string | null;
  deadline: string | null;
  url: string | null;
  location: string | null;
  notes: string | null;
  resumeType: ResumeType | null;
  resumeVersion: number | null;
  contact: string | null;
  workMode: WorkMode | null;
  payPackage: string | null;
  appliedVia: string | null;
  term: string | null;
  createdAt: string;
  updatedAt: string;
};

// One status change. at is the day it happened (YYYY-MM-DD, as the owner
// tells it), or null when nobody recorded the day; recordedAt is when it
// was written down (SQLite UTC).
export type Transition = {
  id: number;
  applicationId: number;
  from: ApplicationStatus | null;
  to: ApplicationStatus;
  at: string | null;
  note: string;
  actor: string;
  recordedAt: string;
};

export type ApplicationDetail = Application & { history: Transition[] };

function check<T>(schema: z.ZodType<T>, data: unknown): Validated<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map(
        (issue): Issue => ({ path: issue.path.join("."), message: issue.message }),
      ),
    };
  }
  return { ok: true, data: result.data };
}

export function validateCreate(data: unknown): Validated<CreateApplicationInput> {
  return check(createApplicationSchema, data);
}

export function validateUpdate(data: unknown): Validated<UpdateApplicationInput> {
  return check(updateApplicationSchema, data);
}
