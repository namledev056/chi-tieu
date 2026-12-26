import { useSyncExternalStore } from "react";
import type { RealtimeChannel, Session, SupabaseClient } from "@supabase/supabase-js";
import { budgetId, db, type Budget, type Category, type SyncKind, type Transaction } from "./db";
import { attachedHousehold, onLocalChange, setAttachedHousehold, tableOf, track, trackAll, type SyncRow } from "./outbox";
import { setCurrentUser } from "./repo";

/**
 * Household sharing over Supabase: one person creates a household and sends an invite link, the
 * other opens it and joins. There is no sign-in screen: each device gets an anonymous Supabase
 * user the first time it creates or joins a household (Auth → "Allow anonymous sign-ins").
 *
 * The app stays local-first. Dexie is still the source the UI reads; this module pushes local
 * changes (db.outbox) to the `sync_items` table and pulls everyone else's changes back. When both
 * people edit the same row, the later edit wins. Without NEXT_PUBLIC_SUPABASE_* env vars it is off.
 * Schema: supabase/schema.sql.
 */

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
// New projects get a publishable key (sb_publishable_…); older ones an anon key. Either works.
const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const sharingConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export interface Member {
  userId: string;
  name: string;
}

export interface SharingState {
  /** The saved session has been read (until then the UI shows nothing). */
  ready: boolean;
  userId: string | null;
  /** The household this device syncs with. */
  household: { id: string; members: Member[] } | null;
  status: "idle" | "syncing" | "offline" | "error" | "outdated";
  lastSync: number | null;
  /** Invite code from a ?join= link, waiting for the user to accept. */
  inviteFromLink: string | null;
}

/** How a device that already has data starts syncing with a household that has data too. */
export type JoinMode = "merge" | "replace";

/* ---------- Store ---------- */

let state: SharingState = {
  ready: !sharingConfigured,
  userId: null,
  household: null,
  status: "idle",
  lastSync: null,
  inviteFromLink: null,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<SharingState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSharing = () => useSyncExternalStore(subscribe, () => state, () => state);

export const memberName = (m: Member | undefined) => m?.name ?? "";

/* ---------- Supabase client ---------- */

let client: SupabaseClient | null = null;
let session: Session | null = null;

async function supabase() {
  if (!client) {
    // Loaded on demand so the offline-only app doesn't ship it to users who never share.
    const { createClient } = await import("@supabase/supabase-js");
    client = createClient(SUPABASE_URL!, SUPABASE_KEY!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "chi-tieu-auth" },
    });
  }
  return client;
}

/** Errors the UI explains; anything else is shown as a generic failure. */
export class SharingError extends Error {
  constructor(public code: "invalidInvite" | "anonDisabled" | "schemaOutdated" | "network" | "unknown", message?: string) {
    super(message ?? code);
  }
}

function fail(error: { message?: string; code?: string } | null | undefined): never {
  const msg = error?.message ?? "";
  // PGRST202: function not found; 42703: column missing; 23514: row kind not allowed yet.
  // All mean supabase/schema.sql is older than the app.
  if (error?.code === "PGRST202" || error?.code === "42703" || error?.code === "23514") throw new SharingError("schemaOutdated", msg);
  if (/invalid invite/i.test(msg)) throw new SharingError("invalidInvite", msg);
  if (/anonymous sign-ins are disabled/i.test(msg)) throw new SharingError("anonDisabled", msg);
  if (/fetch|network/i.test(msg) || (typeof navigator !== "undefined" && !navigator.onLine))
    throw new SharingError("network", msg);
  throw new SharingError("unknown", msg);
}

/* ---------- Start up ---------- */

let started = false;

/** Call once when the app mounts. */
export async function initSharing() {
  if (!sharingConfigured || started) return;
  started = true;
  readInviteFromUrl();
  const sb = await supabase();
  sb.auth.onAuthStateChange((event, s) => {
    // Supabase warns against awaiting other calls inside this callback.
    setTimeout(() => onSession(s, event === "INITIAL_SESSION"), 0);
  });
}

function readInviteFromUrl() {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("join");
  if (!code) return;
  set({ inviteFromLink: code.toUpperCase() });
  url.searchParams.delete("join");
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

export const clearInviteFromLink = () => set({ inviteFromLink: null });

async function onSession(s: Session | null, initial: boolean) {
  const prevUser = session?.user.id;
  session = s;
  const user = s?.user ?? null;
  setCurrentUser(user?.id);
  set({ userId: user?.id ?? null });
  if (!user) {
    stopLoop();
    set({ ready: true, household: null });
    return;
  }
  // Token refresh, or the anonymous sign-in that createHousehold/joinHousehold is handling itself.
  if ((user.id === prevUser && !initial) || joining) {
    set({ ready: true }); // token refresh
    return;
  }
  try {
    const households = await myHouseholds();
    const attached = attachedHousehold();
    if (attached && households.includes(attached)) {
      await startLoop(attached);
    } else if (attached) {
      await detach(); // removed from the household elsewhere
    }
  } catch {
    // Offline at start: keep syncing with the attached household once the network is back.
    const attached = attachedHousehold();
    if (attached) await startLoop(attached);
    set({ status: "offline" });
  }
  set({ ready: true });
}

async function myHouseholds(): Promise<string[]> {
  const sb = await supabase();
  const { data, error } = await sb.from("household_members").select("household_id").eq("user_id", session!.user.id);
  if (error) fail(error);
  return data.map((r) => r.household_id as string);
}

/* ---------- Identity ---------- */

/** A create or join is in progress; it attaches the household itself. */
let joining = false;

/** This device's anonymous user, created on first use. */
async function ensureUser() {
  const sb = await supabase();
  if (session) return;
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) fail(error);
  session = data.session;
  setCurrentUser(session?.user.id);
  set({ userId: session?.user.id ?? null });
}

/* ---------- Household ---------- */

/** Start a household with this device's data. `name` is how the others see this person. */
export async function createHousehold(name: string) {
  joining = true;
  try {
    await ensureUser();
    const sb = await supabase();
    const { data, error } = await sb.rpc("create_household", { p_member_name: name.trim() });
    if (error) fail(error);
    await attach(data as string, "upload");
  } finally {
    joining = false;
  }
}

export async function joinHousehold(code: string, name: string, mode: JoinMode) {
  joining = true;
  try {
    await ensureUser();
    const sb = await supabase();
    const { data, error } = await sb.rpc("join_household", { p_code: code, p_member_name: name.trim() });
    if (error) fail(error);
    set({ inviteFromLink: null });
    await attach(data as string, mode);
  } finally {
    joining = false;
  }
}

export async function createInvite(): Promise<string> {
  const sb = await supabase();
  const { data, error } = await sb.rpc("create_invite", { p_household: state.household!.id });
  if (error) fail(error);
  return data as string;
}

/** Leave the household. This device keeps a copy of the data; the others keep theirs. */
export async function leaveHousehold() {
  const hid = state.household?.id;
  if (!hid) return;
  const sb = await supabase();
  const { error } = await sb.rpc("leave_household", { p_household: hid });
  if (error) fail(error);
  await detach();
}

/** True when this device has transactions, budgets, debts or savings (asked before joining: merge or replace?). */
export const hasLocalData = async () =>
  (await db.txs.count()) + (await db.budgetItems.count()) + (await db.debts.count()) + (await db.goals.count()) > 0;

async function attach(hid: string, mode: "upload" | JoinMode) {
  stopLoop();
  await db.outbox.clear();
  await setCursor(hid, 0);
  if (mode === "replace") {
    await db.transaction("rw", [db.txs, db.cats, db.budgetItems, db.debts, db.debtPlans, db.goals, db.goalEntries], async () => {
      await db.txs.clear();
      await db.cats.clear();
      await db.budgetItems.clear();
      await db.debts.clear();
      await db.debtPlans.clear();
      await db.goals.clear();
      await db.goalEntries.clear();
    });
  }
  setAttachedHousehold(hid);
  if (mode === "upload") await trackAll();
  if (mode === "merge") await mergeInto(hid);
  await startLoop(hid);
}

async function detach() {
  stopLoop();
  const hid = attachedHousehold();
  setAttachedHousehold(null);
  await db.outbox.clear();
  if (hid) await db.settings.delete(cursorKey(hid));
  set({ household: null, status: "idle", lastSync: null });
}

/* ---------- Sync ---------- */

interface RemoteItem {
  kind: SyncKind;
  id: string;
  data: SyncRow | null;
  deleted: boolean;
  updated_at: number;
  rev: number;
}

const PAGE = 500;
const cursorKey = (hid: string) => `syncCursor:${hid}`;
const getCursor = async (hid: string) => ((await db.settings.get(cursorKey(hid)))?.value as number) ?? 0;
const setCursor = (hid: string, rev: number) => db.settings.put({ key: cursorKey(hid), value: rev });

let channel: RealtimeChannel | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let interval: ReturnType<typeof setInterval> | undefined;
let running = false;
let again = false;

const onVisible = () => document.visibilityState === "visible" && syncNow();
const onOnline = () => syncNow();

async function startLoop(hid: string) {
  set({ household: { id: hid, members: state.household?.id === hid ? state.household.members : [] } });
  onLocalChange(() => scheduleSync(800));
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  interval = setInterval(() => document.visibilityState === "visible" && syncNow(), 60_000);
  const sb = await supabase();
  channel = sb
    .channel(`household:${hid}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "sync_items", filter: `household_id=eq.${hid}` },
      () => scheduleSync(300),
    )
    .subscribe();
  await syncNow();
}

function stopLoop() {
  onLocalChange(null);
  clearTimeout(timer);
  clearInterval(interval);
  if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
  if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
  if (channel) client?.removeChannel(channel);
  channel = null;
}

function scheduleSync(ms: number) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

/** Push local changes, then pull everyone else's. Safe to call any time. */
export async function syncNow() {
  const hid = attachedHousehold();
  if (!hid || !session) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  set({ status: "syncing" });
  try {
    do {
      again = false;
      await push(hid);
      await pull(hid);
    } while (again);
    await loadMembers(hid);
    set({ status: "idle", lastSync: Date.now() });
  } catch (err) {
    const outdated = err instanceof SharingError && err.code === "schemaOutdated";
    set({ status: outdated ? "outdated" : navigator.onLine ? "error" : "offline" });
  } finally {
    running = false;
  }
}

async function push(hid: string) {
  const sb = await supabase();
  for (;;) {
    const batch = await db.outbox.limit(200).toArray();
    if (!batch.length) return;
    const items = await Promise.all(
      batch.map(async (o) => {
        const row = (await tableOf(o.kind).get(o.id)) ?? null;
        return { kind: o.kind, id: o.id, data: row, deleted: !row, updated_at: o.at };
      }),
    );
    const { error } = await sb.rpc("push_items", { p_household: hid, p_items: items });
    if (error) fail(error);
    // Drop only entries that didn't change again while the request was in flight.
    await db.transaction("rw", db.outbox, async () => {
      for (const o of batch) {
        if ((await db.outbox.get(o.key))?.at === o.at) await db.outbox.delete(o.key);
      }
    });
  }
}

async function fetchPage(hid: string, after: number): Promise<RemoteItem[]> {
  const sb = await supabase();
  const { data, error } = await sb
    .from("sync_items")
    .select("kind,id,data,deleted,updated_at,rev")
    .eq("household_id", hid)
    .gt("rev", after)
    .order("rev")
    .limit(PAGE);
  if (error) fail(error);
  return data as RemoteItem[];
}

async function pull(hid: string) {
  let cursor = await getCursor(hid);
  for (;;) {
    const items = await fetchPage(hid, cursor);
    if (!items.length) return;
    await applyRemote(items);
    cursor = items[items.length - 1].rev;
    await setCursor(hid, cursor);
    if (items.length < PAGE) return;
  }
}

const SYNC_TABLES = () => [db.txs, db.cats, db.budgetItems, db.debts, db.debtPlans, db.goals, db.goalEntries, db.outbox];

/** Write remote rows locally, unless this device has a newer change to the same row. */
async function applyRemote(items: RemoteItem[]) {
  await db.transaction("rw", SYNC_TABLES(), async () => {
    for (const it of items) {
      const key = `${it.kind}:${it.id}`;
      const local = await db.outbox.get(key);
      if (local && local.at > it.updated_at) continue;
      if (local) await db.outbox.delete(key);
      const table = tableOf(it.kind);
      if (it.deleted || !it.data) await table.delete(it.id);
      else await table.put({ ...it.data, id: it.id });
    }
    await repairOrphans();
  });
}

/**
 * A transaction can point at a category the other person deleted at the same time. Move it to
 * the "Other" category of its type, the same as deleting a category does.
 */
async function repairOrphans() {
  const cats = await db.cats.toArray();
  const ids = new Set(cats.map((c) => c.id));
  const orphans = (await db.txs.toArray()).filter((t) => !ids.has(t.categoryId));
  for (const tx of orphans) {
    const same = cats.filter((c) => c.type === tx.type);
    const fallback = same.find((c) => /khác|other/i.test(c.name)) ?? same[0];
    if (!fallback) continue;
    await db.txs.update(tx.id, { categoryId: fallback.id });
    await track("tx", tx.id);
  }
}

/**
 * Join a household keeping this device's data: take everything from the household, fold local
 * categories into household ones with the same name, then queue the remaining local rows.
 */
async function mergeInto(hid: string) {
  const remote: RemoteItem[] = [];
  for (let after = 0; ; ) {
    const page = await fetchPage(hid, after);
    remote.push(...page);
    if (page.length < PAGE) break;
    after = page[page.length - 1].rev;
  }
  const fromRemote = new Set<string>();

  await db.transaction("rw", SYNC_TABLES(), async () => {
    const remoteCats = remote.filter((r) => r.kind === "cat" && !r.deleted && r.data).map((r) => r.data as Category);
    const remoteIds = new Set(remote.map((r) => `${r.kind}:${r.id}`));
    const nameKey = (c: Category) => `${c.type}:${c.name.trim().toLowerCase()}`;
    const byName = new Map(remoteCats.map((c) => [nameKey(c), c.id]));

    for (const local of await db.cats.toArray()) {
      const target = byName.get(nameKey(local));
      if (!target || target === local.id) continue;
      await db.txs.where("categoryId").equals(local.id).modify({ categoryId: target });
      for (const b of await db.budgetItems.where("categoryId").equals(local.id).toArray()) {
        await db.budgetItems.delete(b.id);
        const id = budgetId(target, b.month);
        if (!remoteIds.has(`budget:${id}`)) await db.budgetItems.put({ ...b, id, categoryId: target } satisfies Budget);
      }
      await db.cats.delete(local.id);
    }

    const referenced = new Set((await db.txs.toArray()).map((t: Transaction) => t.categoryId));
    for (const it of remote) {
      const key = `${it.kind}:${it.id}`;
      // Keep a category the household deleted if this device still has transactions in it.
      if (it.kind === "cat" && (it.deleted || !it.data) && referenced.has(it.id)) continue;
      const table = tableOf(it.kind);
      if (it.deleted || !it.data) await table.delete(it.id);
      else await table.put({ ...it.data, id: it.id });
      fromRemote.add(key);
    }
  });

  await trackAll(fromRemote);
  if (remote.length) await setCursor(hid, remote[remote.length - 1].rev);
}

async function loadMembers(hid: string) {
  const sb = await supabase();
  const { data, error } = await sb.from("household_members").select("user_id,name,joined_at").eq("household_id", hid);
  if (error) fail(error);
  const members = data
    .sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)))
    .map((m) => ({ userId: m.user_id as string, name: m.name as string }));
  if (attachedHousehold() === hid) set({ household: { id: hid, members } });
}
