import { $, component$, useStore, useVisibleTask$ } from "@builder.io/qwik";
import type { DocumentHead } from "@builder.io/qwik-city";
import {
  AUDIENCES,
  DEFAULT_FORM,
  FIELD_NOTES,
  LAUNCH_WINDOWS,
  PRIORITIES,
  formatTime,
  getAudience,
  getPriority,
  getSurveyScore,
  getWindow,
  loadDraft,
  loadTickets,
  makeLog,
  makeTicket,
  saveDraft,
  saveTickets,
  simulateSurveySync,
  validateSurvey,
} from "~/lib/quietform";
import type {
  SurveyForm,
  SurveyLog,
  SurveyStatus,
  SurveyTicket,
} from "~/lib/quietform";

type SurveyStep = "signal" | "shape" | "send";

const STEPS: Array<{
  key: SurveyStep;
  label: string;
  note: string;
}> = [
  { key: "signal", label: "Signal", note: "Owner and launch story" },
  { key: "shape", label: "Shape", note: "Audience and timing" },
  { key: "send", label: "Send", note: "Priority and constraint" },
];

function getStatusLabel(status: SurveyStatus): string {
  const labels: Record<SurveyStatus, string> = {
    draft: "Draft",
    syncing: "Syncing",
    received: "Received",
    failed: "Retry",
  };

  return labels[status];
}

function getStatusClass(status: SurveyStatus): string {
  const classes: Record<SurveyStatus, string> = {
    draft: "border-ink/20 bg-paper text-ink",
    syncing: "border-sun bg-sun text-ink",
    received: "border-leaf bg-leaf text-paper",
    failed: "border-coral bg-coral text-paper",
  };

  return classes[status];
}

export default component$(() => {
  const state = useStore({
    form: { ...DEFAULT_FORM } as SurveyForm,
    tickets: [] as SurveyTicket[],
    logs: [
      makeLog(
        "Quiet page rendered",
        "The survey shell is static until a field or submit action is touched.",
        "draft",
      ),
      makeLog(
        "Optimistic ledger waiting",
        "Submitted briefs will appear immediately, then reconcile with the mock desk.",
        "draft",
      ),
    ] as SurveyLog[],
    activeStep: "signal" as SurveyStep,
    error: "",
    simulateFailure: false,
    copied: false,
    draftRestored: false,
  });

  // Browser storage is client-only; the survey shell still renders as static HTML.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    const restoredDraft = loadDraft();
    const restoredTickets = loadTickets();

    if (restoredDraft) {
      state.form = restoredDraft;
      state.draftRestored = true;
    }

    if (restoredTickets.length > 0) {
      state.tickets = restoredTickets;
    }

    if (restoredDraft || restoredTickets.length > 0) {
      state.logs = [
        makeLog(
          "Local survey state restored",
          `${restoredDraft ? "Draft" : "No draft"} and ${restoredTickets.length} brief${restoredTickets.length === 1 ? "" : "s"} resumed from this browser.`,
          "received",
        ),
        ...state.logs,
      ].slice(0, 6);
    }
  });

  const persistDraft$ = $(() => {
    saveDraft({ ...state.form });
  });

  const pushLog$ = $((label: string, detail: string, status: SurveyStatus) => {
    state.logs = [makeLog(label, detail, status), ...state.logs].slice(0, 6);
  });

  const syncTicket$ = $(async (ticketId: string, shouldFail: boolean) => {
    try {
      await simulateSurveySync(shouldFail);

      state.tickets = state.tickets.map((ticket) =>
        ticket.id === ticketId
          ? {
              ...ticket,
              status: "received",
              updatedAt: new Date().toISOString(),
            }
          : ticket,
      );
      saveTickets(state.tickets);
      await pushLog$(
        "Mock desk received",
        "The optimistic brief is now confirmed without changing its position.",
        "received",
      );
    } catch (error) {
      state.tickets = state.tickets.map((ticket) =>
        ticket.id === ticketId
          ? {
              ...ticket,
              status: "failed",
              updatedAt: new Date().toISOString(),
            }
          : ticket,
      );
      saveTickets(state.tickets);
      await pushLog$(
        "Brief held locally",
        error instanceof Error
          ? error.message
          : "The brief stayed visible and can be retried.",
        "failed",
      );
    }
  });

  const submitSurvey$ = $(async () => {
    const validationError = validateSurvey(state.form);
    state.error = validationError ?? "";

    if (validationError) {
      await pushLog$("Survey check", validationError, "failed");
      return;
    }

    const ticket = makeTicket(state.form, state.tickets.length);
    state.tickets = [ticket, ...state.tickets];
    saveTickets(state.tickets);
    saveDraft({ ...state.form });
    await pushLog$(
      "Optimistic brief",
      `${ticket.email} appeared in the ledger before the mock desk answered.`,
      "syncing",
    );

    const shouldFail = state.simulateFailure;
    state.simulateFailure = false;
    await syncTicket$(ticket.id, shouldFail);
  });

  const retryTicket$ = $(async (ticketId: string) => {
    state.tickets = state.tickets.map((ticket) =>
      ticket.id === ticketId
        ? {
            ...ticket,
            status: "syncing",
            attempts: ticket.attempts + 1,
            updatedAt: new Date().toISOString(),
          }
        : ticket,
    );
    saveTickets(state.tickets);
    await pushLog$(
      "Retry queued",
      "The brief moved back to syncing without losing its place.",
      "syncing",
    );
    await syncTicket$(ticketId, false);
  });

  const clearLedger$ = $(() => {
    state.tickets = [];
    saveTickets([]);
    state.logs = [
      makeLog(
        "Ledger cleared",
        "All local survey briefs were removed.",
        "draft",
      ),
      ...state.logs,
    ].slice(0, 6);
  });

  const resetDraft$ = $(async () => {
    state.form = { ...DEFAULT_FORM };
    saveDraft(state.form);
    state.error = "";
    state.draftRestored = false;
    await pushLog$(
      "Draft reset",
      "The local form draft returned to defaults.",
      "draft",
    );
  });

  const copyBrief$ = $(async () => {
    const latest = state.tickets[0];

    if (!latest || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }

    const text = `Quietform brief #${latest.position}: ${latest.summary}`;
    await navigator.clipboard.writeText(text);
    state.copied = true;
    await pushLog$("Brief copied", text, "received");
    window.setTimeout(() => {
      state.copied = false;
    }, 1300);
  });

  const currentScore = getSurveyScore(state.form);
  const latestTicket = state.tickets[0];
  const receivedCount = state.tickets.filter(
    (ticket) => ticket.status === "received",
  ).length;
  const failedCount = state.tickets.filter(
    (ticket) => ticket.status === "failed",
  ).length;

  return (
    <main class="bg-paper text-ink min-h-screen overflow-x-hidden">
      <section class="mx-auto max-w-[1600px] px-3 py-4 sm:px-5 lg:px-8 xl:px-10">
        <header class="quiet-hero border-ink bg-ink text-paper relative overflow-hidden rounded-[2rem] border p-5 shadow-[12px_12px_0_rgba(23,33,28,0.14)] sm:rounded-[2.6rem] sm:p-8 lg:p-10 xl:p-12">
          <div class="relative z-10 grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.34fr)] xl:items-end">
            <div>
              <p class="text-sun font-mono text-xs tracking-[0.38em] uppercase">
                Quietform
              </p>
              <h1 class="mt-5 max-w-6xl font-serif text-5xl leading-[0.88] font-black tracking-[-0.06em] sm:text-7xl lg:text-8xl xl:text-9xl">
                A launch survey that files the answer first.
              </h1>
              <p class="text-paper/68 mt-6 max-w-2xl text-base leading-8">
                A static Qwik survey for early launch research. The page stays
                useful before interaction, then wakes the draft and submit
                handlers only when the visitor needs them.
              </p>
            </div>

            <div class="grid gap-4">
              <div class="border-paper/12 bg-paper/8 rounded-[1.8rem] border p-5">
                <div class="flex items-end justify-between gap-4">
                  <div>
                    <p class="text-paper/45 font-mono text-[11px] tracking-[0.22em] uppercase">
                      draft pulse
                    </p>
                    <p class="mt-3 font-serif text-6xl leading-none font-black">
                      {currentScore}
                    </p>
                  </div>
                  <p class="text-paper/55 max-w-28 pb-2 text-right text-xs leading-5">
                    {state.draftRestored ? "restored locally" : "live estimate"}
                  </p>
                </div>
              </div>

              <div class="grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
                {FIELD_NOTES.map((note) => (
                  <div
                    key={note.label}
                    class="border-paper/12 flex items-center justify-between gap-4 rounded-2xl border px-4 py-3"
                  >
                    <span class="text-paper/45 font-mono text-[10px] tracking-[0.16em] uppercase">
                      {note.label}
                    </span>
                    <span class="text-sun text-sm font-black">
                      {note.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </header>

        <section class="mt-6 grid gap-6 2xl:grid-cols-[minmax(0,1fr)_24rem] 2xl:items-start">
          <section class="survey-sheet border-ink bg-cream relative overflow-hidden rounded-[2rem] border p-4 shadow-[12px_12px_0_rgba(23,33,28,0.12)] sm:rounded-[2.6rem] sm:p-7 lg:p-9 xl:p-10">
            <div class="fold-corner" />

            <header class="relative z-10 grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,0.28fr)]">
              <div>
                <p class="text-ink/45 font-mono text-xs tracking-[0.38em] uppercase">
                  launch field sheet
                </p>
                <h2 class="mt-4 max-w-6xl font-serif text-4xl leading-[0.92] font-black tracking-[-0.055em] sm:text-6xl lg:text-7xl xl:text-8xl">
                  Write the launch brief while the network catches up.
                </h2>
              </div>

              <div class="notebook-card border-ink bg-paper self-start rounded-[1.6rem] border p-4">
                <p class="text-ink/45 font-mono text-xs tracking-[0.24em] uppercase">
                  Qwik angle
                </p>
                <p class="text-ink/68 mt-3 text-sm leading-6">
                  Static markup first. The brief is committed locally at submit,
                  then reconciled with the mock API.
                </p>
              </div>
            </header>

            <div class="relative z-10 mt-8 grid gap-6 xl:mt-10">
              <nav class="grid gap-3 md:grid-cols-3">
                {STEPS.map((step, index) => (
                  <button
                    key={step.key}
                    type="button"
                    onClick$={() => (state.activeStep = step.key)}
                    class={`min-h-32 rounded-[1.4rem] border px-4 py-4 text-left transition sm:px-5 ${
                      state.activeStep === step.key
                        ? "border-ink bg-ink text-paper"
                        : "border-ink/15 bg-paper text-ink hover:border-ink"
                    }`}
                  >
                    <span class="font-mono text-[10px] tracking-[0.22em] uppercase">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span class="mt-3 block text-xl font-black">
                      {step.label}
                    </span>
                    <span class="mt-1 block text-xs leading-5 opacity-65">
                      {step.note}
                    </span>
                  </button>
                ))}
              </nav>

              <form
                preventdefault:submit
                onSubmit$={submitSurvey$}
                class="grid min-w-0 gap-5"
              >
                <section class="border-ink rounded-[1.8rem] border bg-white p-5 sm:p-7">
                  <div class="border-ink/18 flex flex-col gap-3 border-b border-dashed pb-5 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p class="text-ink/45 font-mono text-xs tracking-[0.26em] uppercase">
                        signal
                      </p>
                      <h3 class="mt-2 text-3xl font-black tracking-[-0.04em]">
                        Who owns the launch note?
                      </h3>
                    </div>
                    <span class="border-ink/20 bg-paper rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.16em] uppercase">
                      saved locally
                    </span>
                  </div>

                  <div class="mt-6 grid gap-4 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1fr)]">
                    <label class="grid min-w-0 gap-2">
                      <span class="text-ink/45 font-mono text-xs tracking-[0.22em] uppercase">
                        Email
                      </span>
                      <input
                        type="email"
                        class="bg-paper focus:border-ink border-ink/18 min-w-0 rounded-2xl border px-4 py-4 outline-none"
                        placeholder="you@launch.dev"
                        value={state.form.email}
                        onInput$={async (_, target) => {
                          state.form.email = target.value;
                          await persistDraft$();
                        }}
                      />
                    </label>

                    <label class="grid min-w-0 gap-2">
                      <span class="text-ink/45 font-mono text-xs tracking-[0.22em] uppercase">
                        Launch signal
                      </span>
                      <input
                        class="bg-paper focus:border-ink border-ink/18 min-w-0 rounded-2xl border px-4 py-4 outline-none"
                        placeholder="Invite 40 beta teams into a calmer launch"
                        value={state.form.signal}
                        onInput$={async (_, target) => {
                          state.form.signal = target.value;
                          await persistDraft$();
                        }}
                      />
                    </label>
                  </div>
                </section>

                <section class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,0.42fr)]">
                  <div class="border-ink rounded-[1.8rem] border bg-white p-5 sm:p-7">
                    <p class="text-ink/45 font-mono text-xs tracking-[0.26em] uppercase">
                      audience
                    </p>
                    <div class="mt-5 grid gap-3 sm:grid-cols-2">
                      {AUDIENCES.map((audience) => (
                        <button
                          key={audience.key}
                          type="button"
                          onClick$={async () => {
                            state.form.audience = audience.key;
                            await persistDraft$();
                          }}
                          class={`rounded-2xl border px-4 py-4 text-left transition ${
                            state.form.audience === audience.key
                              ? "border-ink bg-ink text-paper"
                              : "border-ink/18 bg-paper text-ink hover:border-ink"
                          }`}
                        >
                          <span class="block text-base font-black">
                            {audience.label}
                          </span>
                          <span class="mt-1 block text-sm opacity-65">
                            {audience.cue}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div class="border-ink bg-leaf text-paper rounded-[1.8rem] border p-5 sm:p-7">
                    <p class="text-paper/55 font-mono text-xs tracking-[0.26em] uppercase">
                      launch window
                    </p>
                    <div class="mt-5 grid gap-3">
                      {LAUNCH_WINDOWS.map((window) => (
                        <button
                          key={window.key}
                          type="button"
                          onClick$={async () => {
                            state.form.launchWindow = window.key;
                            await persistDraft$();
                          }}
                          class={`rounded-2xl border px-4 py-4 text-left transition ${
                            state.form.launchWindow === window.key
                              ? "border-paper bg-paper text-ink"
                              : "border-paper/20 bg-paper/8 text-paper hover:border-paper/60"
                          }`}
                        >
                          <span class="block text-base font-black">
                            {window.label}
                          </span>
                          <span class="mt-1 block text-sm opacity-65">
                            {window.note}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                <section class="border-ink rounded-[1.8rem] border bg-white p-5 sm:p-7">
                  <div class="grid gap-5 xl:grid-cols-[minmax(0,0.56fr)_minmax(0,1fr)]">
                    <div>
                      <p class="text-ink/45 font-mono text-xs tracking-[0.26em] uppercase">
                        priority
                      </p>
                      <div class="mt-5 grid gap-3 sm:grid-cols-2">
                        {PRIORITIES.map((priority) => (
                          <button
                            key={priority.key}
                            type="button"
                            onClick$={async () => {
                              state.form.priority = priority.key;
                              await persistDraft$();
                            }}
                            class={`rounded-2xl border px-4 py-4 text-left transition ${
                              state.form.priority === priority.key
                                ? "border-sun bg-sun text-ink"
                                : "border-ink/18 bg-paper text-ink hover:border-ink"
                            }`}
                          >
                            <span class="block text-base font-black">
                              {priority.label}
                            </span>
                            <span class="mt-1 block font-mono text-[11px] tracking-[0.16em] uppercase opacity-60">
                              weight {priority.weight}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div class="grid min-w-0 gap-4">
                      <label class="grid min-w-0 gap-2">
                        <span class="text-ink/45 font-mono text-xs tracking-[0.22em] uppercase">
                          Constraint
                        </span>
                        <textarea
                          class="bg-paper focus:border-ink border-ink/18 min-h-36 min-w-0 resize-none rounded-2xl border px-4 py-4 outline-none"
                          placeholder="We need the first response to feel instant."
                          value={state.form.constraint}
                          onInput$={async (_, target) => {
                            state.form.constraint = target.value;
                            await persistDraft$();
                          }}
                        />
                      </label>

                      <div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <div class="border-ink bg-sun rounded-2xl border p-5">
                          <p class="font-mono text-[11px] tracking-[0.22em] uppercase">
                            readiness
                          </p>
                          <p class="mt-2 font-serif text-6xl leading-none font-black">
                            {currentScore}
                          </p>
                        </div>
                        <label class="flex items-center gap-3 text-sm font-bold sm:justify-end">
                          <input
                            type="checkbox"
                            checked={state.simulateFailure}
                            onChange$={(_, target) =>
                              (state.simulateFailure = target.checked)
                            }
                            class="accent-ink h-5 w-5"
                          />
                          fail next sync
                        </label>
                        <button
                          type="submit"
                          class="bg-ink text-paper border-ink rounded-2xl border px-5 py-5 text-sm font-black tracking-[0.18em] uppercase transition hover:-translate-y-0.5 sm:col-span-2"
                        >
                          File survey
                        </button>
                      </div>
                    </div>
                  </div>

                  {state.error && (
                    <p class="border-coral bg-coral/10 text-coral mt-4 rounded-2xl border px-4 py-3 text-sm font-bold">
                      {state.error}
                    </p>
                  )}
                </section>
              </form>
            </div>
          </section>

          <aside class="grid content-start gap-5 self-start xl:grid-cols-2 2xl:grid-cols-1">
            <section class="border-ink rounded-[2rem] border bg-white p-5 shadow-[10px_10px_0_rgba(23,33,28,0.12)] sm:p-6">
              <div class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-ink/45 font-mono text-xs tracking-[0.3em] uppercase">
                    optimistic ledger
                  </p>
                  <h2 class="mt-2 font-serif text-4xl leading-none font-black tracking-[-0.05em] sm:text-5xl">
                    Filed before confirmed.
                  </h2>
                </div>
                <button
                  type="button"
                  onClick$={clearLedger$}
                  class="border-ink/20 text-ink/55 rounded-full border px-3 py-1 text-xs font-black tracking-[0.12em] uppercase"
                >
                  clear
                </button>
              </div>

              <div class="mt-5 grid grid-cols-3 gap-2">
                <div class="border-ink/18 bg-paper rounded-2xl border p-3">
                  <p class="text-ink/45 font-mono text-[10px] tracking-[0.18em] uppercase">
                    all
                  </p>
                  <p class="text-2xl font-black">{state.tickets.length}</p>
                </div>
                <div class="border-ink/18 bg-paper rounded-2xl border p-3">
                  <p class="text-ink/45 font-mono text-[10px] tracking-[0.18em] uppercase">
                    ok
                  </p>
                  <p class="text-2xl font-black">{receivedCount}</p>
                </div>
                <div class="border-ink/18 bg-paper rounded-2xl border p-3">
                  <p class="text-ink/45 font-mono text-[10px] tracking-[0.18em] uppercase">
                    retry
                  </p>
                  <p class="text-2xl font-black">{failedCount}</p>
                </div>
              </div>

              <div class="mt-5">
                {latestTicket ? (
                  <article class="ticket-card border-ink bg-paper rounded-[1.5rem] border p-4">
                    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between 2xl:flex-col">
                      <div>
                        <p class="text-ink/45 font-mono text-xs tracking-[0.2em] uppercase">
                          #{latestTicket.position}
                        </p>
                        <h3 class="mt-1 text-xl font-black">
                          {getAudience(latestTicket.audience).label}
                        </h3>
                      </div>
                      <span
                        class={`self-start rounded-full border px-3 py-1 text-xs font-black ${getStatusClass(
                          latestTicket.status,
                        )}`}
                      >
                        {getStatusLabel(latestTicket.status)}
                      </span>
                    </div>
                    <p class="text-ink/65 mt-3 text-sm break-all">
                      {latestTicket.email}
                    </p>
                    <p class="text-ink/70 mt-3 text-sm leading-6">
                      {latestTicket.summary}
                    </p>
                    <div class="text-ink/45 mt-4 grid grid-cols-2 gap-2 font-mono text-[11px] tracking-[0.14em] uppercase">
                      <span>{getPriority(latestTicket.priority).label}</span>
                      <span class="text-right">
                        {getWindow(latestTicket.launchWindow).label}
                      </span>
                    </div>
                    {latestTicket.status === "failed" && (
                      <button
                        type="button"
                        onClick$={() => retryTicket$(latestTicket.id)}
                        class="bg-coral text-paper border-coral mt-4 w-full rounded-2xl border px-4 py-3 text-sm font-black tracking-[0.14em] uppercase"
                      >
                        Retry brief
                      </button>
                    )}
                  </article>
                ) : (
                  <p class="border-ink/25 bg-paper text-ink/60 rounded-[1.5rem] border border-dashed p-5 text-sm leading-6">
                    File the survey and the brief appears here immediately,
                    before the mock survey desk replies.
                  </p>
                )}
              </div>

              <div class="mt-5 grid gap-2 sm:grid-cols-2 2xl:grid-cols-1">
                <button
                  type="button"
                  onClick$={copyBrief$}
                  class="bg-sun border-ink text-ink rounded-2xl border px-4 py-3 text-sm font-black tracking-[0.14em] uppercase"
                >
                  {state.copied ? "Copied" : "Copy latest"}
                </button>
                <button
                  type="button"
                  onClick$={resetDraft$}
                  class="border-ink/20 text-ink/60 rounded-2xl border bg-white px-4 py-3 text-sm font-black tracking-[0.14em] uppercase"
                >
                  Reset draft
                </button>
              </div>
            </section>

            <section class="border-ink bg-cream rounded-[2rem] border p-5 sm:p-6">
              <p class="text-ink/45 font-mono text-xs tracking-[0.3em] uppercase">
                desk log
              </p>
              <div class="mt-5 grid gap-4 lg:grid-cols-2 2xl:grid-cols-1">
                {state.logs.map((log) => (
                  <article key={log.id} class="border-ink/18 border-l-4 pl-4">
                    <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <h3 class="font-black tracking-[-0.03em]">{log.label}</h3>
                      <span
                        class={`self-start rounded-full border px-2 py-0.5 text-[10px] font-black ${getStatusClass(
                          log.status,
                        )}`}
                      >
                        {getStatusLabel(log.status)}
                      </span>
                    </div>
                    <p class="text-ink/60 mt-1 text-sm leading-5">
                      {log.detail}
                    </p>
                    <p class="text-ink/35 mt-2 font-mono text-[10px] tracking-[0.18em] uppercase">
                      {formatTime(log.createdAt)}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          </aside>
        </section>
      </section>
    </main>
  );
});

export const head: DocumentHead = {
  title: "Quietform | Qwik Launch Survey",
  meta: [
    {
      name: "description",
      content:
        "Minimal Qwik launch survey with optimistic submissions, local draft recovery, retryable sync, Tailwind CSS 4, and static deployment.",
    },
  ],
};
