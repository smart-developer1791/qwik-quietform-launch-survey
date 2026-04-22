export type AudienceKey = "solo" | "team" | "agency" | "community";
export type PriorityKey = "clarity" | "speed" | "proof" | "calm";
export type LaunchWindowKey = "this-month" | "next-quarter" | "exploring";
export type SurveyStatus = "draft" | "syncing" | "received" | "failed";

export interface SurveyForm {
  email: string;
  audience: AudienceKey;
  launchWindow: LaunchWindowKey;
  priority: PriorityKey;
  signal: string;
  constraint: string;
}

export interface SurveyTicket {
  id: string;
  email: string;
  audience: AudienceKey;
  launchWindow: LaunchWindowKey;
  priority: PriorityKey;
  signal: string;
  constraint: string;
  status: SurveyStatus;
  score: number;
  summary: string;
  attempts: number;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface SurveyLog {
  id: string;
  label: string;
  detail: string;
  status: SurveyStatus;
  createdAt: string;
}

export const QUIETFORM_DRAFT_KEY = "quietform-launch-survey-draft-v1";
export const QUIETFORM_TICKETS_KEY = "quietform-launch-survey-tickets-v1";

export const DEFAULT_FORM: SurveyForm = {
  email: "",
  audience: "team",
  launchWindow: "this-month",
  priority: "clarity",
  signal: "",
  constraint: "",
};

export const AUDIENCES: Array<{
  key: AudienceKey;
  label: string;
  cue: string;
}> = [
  { key: "solo", label: "Solo builder", cue: "One clear launch lane" },
  { key: "team", label: "Small team", cue: "Shared release pulse" },
  { key: "agency", label: "Agency", cue: "Client-ready signal" },
  { key: "community", label: "Community", cue: "Member-first rollout" },
];

export const PRIORITIES: Array<{
  key: PriorityKey;
  label: string;
  weight: number;
}> = [
  { key: "clarity", label: "Clarity", weight: 34 },
  { key: "speed", label: "Speed", weight: 27 },
  { key: "proof", label: "Proof", weight: 31 },
  { key: "calm", label: "Calm", weight: 24 },
];

export const LAUNCH_WINDOWS: Array<{
  key: LaunchWindowKey;
  label: string;
  note: string;
}> = [
  {
    key: "this-month",
    label: "This month",
    note: "Ready to route",
  },
  {
    key: "next-quarter",
    label: "Next quarter",
    note: "Needs signal shaping",
  },
  {
    key: "exploring",
    label: "Exploring",
    note: "Collecting quiet intent",
  },
];

export const FIELD_NOTES = [
  { label: "Static shell", value: "paper first" },
  { label: "Draft state", value: "local" },
  { label: "Submit lane", value: "optimistic" },
] as const;

export function getAudience(key: AudienceKey) {
  return AUDIENCES.find((audience) => audience.key === key) ?? AUDIENCES[1];
}

export function getPriority(key: PriorityKey) {
  return PRIORITIES.find((priority) => priority.key === key) ?? PRIORITIES[0];
}

export function getWindow(key: LaunchWindowKey) {
  return LAUNCH_WINDOWS.find((item) => item.key === key) ?? LAUNCH_WINDOWS[0];
}

export function getSurveyScore(form: SurveyForm): number {
  const priority = getPriority(form.priority).weight;
  const signalBonus = Math.min(28, Math.floor(form.signal.trim().length / 4));
  const constraintBonus = form.constraint.trim().length > 12 ? 12 : 5;
  const windowBonus =
    form.launchWindow === "this-month"
      ? 18
      : form.launchWindow === "next-quarter"
        ? 12
        : 8;

  return Math.min(99, priority + signalBonus + constraintBonus + windowBonus);
}

export function validateSurvey(form: SurveyForm): string | null {
  if (!form.email.trim()) {
    return "Email is required so the launch brief has an owner.";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
    return "Use a valid email address.";
  }

  if (form.signal.trim().length < 8) {
    return "Add at least 8 characters for the launch signal.";
  }

  if (form.constraint.trim().length < 4) {
    return "Add one launch constraint, even a tiny one.";
  }

  return null;
}

export function makeTicket(
  form: SurveyForm,
  existingCount: number,
): SurveyTicket {
  const now = new Date().toISOString();
  const audience = getAudience(form.audience);
  const priority = getPriority(form.priority);
  const score = getSurveyScore(form);

  return {
    id: `quiet-${Date.now().toString(36)}`,
    email: form.email.trim(),
    audience: form.audience,
    launchWindow: form.launchWindow,
    priority: form.priority,
    signal: form.signal.trim(),
    constraint: form.constraint.trim(),
    status: "syncing",
    score,
    summary: `${audience.label} wants ${priority.label.toLowerCase()} with a ${score}% readiness pulse.`,
    attempts: 1,
    position: 17 + existingCount,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeLog(
  label: string,
  detail: string,
  status: SurveyStatus,
): SurveyLog {
  return {
    id: `quiet-log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    detail,
    status,
    createdAt: new Date().toISOString(),
  };
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export async function simulateSurveySync(shouldFail: boolean) {
  await new Promise((resolve) => setTimeout(resolve, 880));

  if (shouldFail) {
    throw new Error(
      "Mock survey desk rejected this sync. The optimistic brief stayed local.",
    );
  }

  return {
    syncedAt: new Date().toISOString(),
  };
}

export function saveDraft(form: SurveyForm) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(QUIETFORM_DRAFT_KEY, JSON.stringify(form));
}

export function loadDraft(): SurveyForm | null {
  if (typeof window === "undefined") {
    return null;
  }

  const raw = window.localStorage.getItem(QUIETFORM_DRAFT_KEY);

  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as SurveyForm;
  } catch {
    return null;
  }
}

export function saveTickets(tickets: SurveyTicket[]) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(QUIETFORM_TICKETS_KEY, JSON.stringify(tickets));
}

export function loadTickets(): SurveyTicket[] {
  if (typeof window === "undefined") {
    return [];
  }

  const raw = window.localStorage.getItem(QUIETFORM_TICKETS_KEY);

  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as SurveyTicket[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
