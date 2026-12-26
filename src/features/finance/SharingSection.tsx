"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { RefreshCw, Share2, UserPlus, Users } from "lucide-react";
import {
  createHousehold,
  createInvite,
  hasLocalData,
  joinHousehold,
  leaveHousehold,
  memberName,
  sharingConfigured,
  SharingError,
  syncNow,
  useSharing,
  type JoinMode,
} from "./sharing";
import { useI18n, useT, type Dict } from "./i18n";
import { cx } from "./ui";
import s from "./finance.module.css";

const errorText = (t: Dict, err: unknown) => {
  const code = err instanceof SharingError ? err.code : "unknown";
  return code === "invalidInvite"
    ? t.errInvalidInvite
    : code === "anonDisabled"
      ? t.errAnonDisabled
      : code === "schemaOutdated"
        ? t.errSchemaOutdated
      : code === "network"
        ? t.errNetwork
        : t.errUnknown;
};

/** "ABCDEFGH" → "ABCD-EFGH" for reading aloud; the server ignores the dash. */
const formatCode = (code: string) => code.replace(/^(.{4})(.{4})$/, "$1-$2");

/** Run an async action with a busy flag and a translated error message. */
function useAction() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export default function SharingSection() {
  const t = useT();
  const sharing = useSharing();
  let body: React.ReactNode;
  if (!sharingConfigured) body = <p className={s.note}>{t.sharingNotConfigured}</p>;
  else if (!sharing.ready) return null;
  else if (sharing.household) body = <Household />;
  else body = <Setup />;

  return (
    <>
      <div className={s.secHead}>
        <h2 className={s.secTitle}>{t.sharingTitle}</h2>
      </div>
      <section className={s.card} aria-label={t.sharingTitle}>
        {body}
      </section>
    </>
  );
}

function JoinModePicker({ mode, setMode }: { mode: JoinMode; setMode: (m: JoinMode) => void }) {
  const t = useT();
  return (
    <div className={s.field}>
      <span>{t.localDataChoice}</span>
      <div className={s.seg} role="group" aria-label={t.localDataChoice}>
        <button type="button" aria-pressed={mode === "merge"} onClick={() => setMode("merge")}>
          {t.joinMerge}
        </button>
        <button type="button" aria-pressed={mode === "replace"} onClick={() => setMode("replace")}>
          {t.joinReplace}
        </button>
      </div>
      <p className={s.hint}>{mode === "merge" ? t.joinMergeHint : t.joinReplaceHint}</p>
    </div>
  );
}

/** Not in a household yet: create one, or join from an invite link or code. No sign-in. */
function Setup() {
  const t = useT();
  const { inviteFromLink } = useSharing();
  const [name, setName] = useState("");
  const [code, setCode] = useState(inviteFromLink ?? "");
  const [mode, setMode] = useState<JoinMode>("merge");
  const [localData, setLocalData] = useState(false);
  const { busy, error, run } = useAction();

  useEffect(() => {
    hasLocalData().then(setLocalData);
  }, []);

  const hasCode = code.replace(/-/g, "").length >= 8;
  const join = () => {
    if (mode === "replace" && localData && !window.confirm(t.joinReplaceHint)) return;
    run(() => joinHousehold(code, name, localData ? mode : "replace"));
  };

  return (
    <form
      className={s.payeeForm}
      onSubmit={(e) => {
        e.preventDefault();
        if (inviteFromLink) join();
        else run(() => createHousehold(name));
      }}
    >
      <p className={s.note}>{inviteFromLink ? t.invited : t.sharingIntro}</p>
      <label className={s.field}>
        <span>{t.yourName}</span>
        <input
          className={s.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.yourNamePlaceholder}
          autoComplete="nickname"
          maxLength={40}
          required
        />
      </label>

      {inviteFromLink ? (
        <>
          {localData && <JoinModePicker mode={mode} setMode={setMode} />}
          <button type="submit" className={s.btn} disabled={busy || !name.trim()}>
            <UserPlus aria-hidden />
            {t.join}
          </button>
        </>
      ) : (
        <>
          <button type="submit" className={s.btn} disabled={busy || !name.trim()}>
            <Users aria-hidden />
            {t.createHousehold}
          </button>
          <label className={cx(s.field, s.mt)}>
            <span>{t.haveInvite}</span>
            <input
              className={s.input}
              aria-label={t.inviteCode}
              autoCapitalize="characters"
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="ABCD-EFGH"
              maxLength={9}
            />
          </label>
          {hasCode && (
            <>
              {localData && <JoinModePicker mode={mode} setMode={setMode} />}
              <button type="button" className={cx(s.btn, s.btnGhost)} disabled={busy || !name.trim()} onClick={join}>
                {t.join}
              </button>
            </>
          )}
        </>
      )}
      {error && <p className={s.errorText}>{error}</p>}
    </form>
  );
}

function Household() {
  const { lang, t } = useI18n();
  const { household, userId, status, lastSync } = useSharing();
  const [invite, setInvite] = useState<{ code: string; link: string; qr: string } | null>(null);
  const [msg, setMsg] = useState("");
  const { busy, error, run } = useAction();

  const makeInvite = () =>
    run(async () => {
      const code = await createInvite();
      const link = `${window.location.origin}/?join=${code}`;
      const qr = await QRCode.toDataURL(link, { errorCorrectionLevel: "M", margin: 2, width: 480 });
      setInvite({ code, link, qr });
    });

  const shareInvite = async () => {
    if (!invite) return;
    const text = t.inviteShareText(formatCode(invite.code));
    if (navigator.share) {
      try {
        await navigator.share({ text, url: invite.link });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    await navigator.clipboard?.writeText(`${text}\n${invite.link}`);
    setMsg(t.copied);
  };

  const time = lastSync
    ? new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { hour: "2-digit", minute: "2-digit" }).format(lastSync)
    : "";
  const statusText =
    status === "syncing"
      ? t.syncing
      : status === "offline"
        ? t.syncOffline
        : status === "error"
          ? t.syncError
          : status === "outdated"
            ? t.errSchemaOutdated
          : lastSync
            ? t.syncedAt(time)
            : "";

  return (
    <div className={s.payeeForm}>
      <span className={s.fieldLabel}>{t.members}</span>
      <ul className={s.memberList} aria-label={t.members}>
        {household!.members.map((m) => (
          <li key={m.userId}>
            <b>{memberName(m)}</b>
            {m.userId === userId && <span className={s.muted}>{t.you}</span>}
          </li>
        ))}
      </ul>
      <p className={status === "error" || status === "outdated" ? s.errorText : s.hint} role="status" data-testid="sync-status">
        {statusText}
      </p>

      {invite ? (
        <div className={s.qrCard}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={invite.qr} alt={t.inviteQrAlt(invite.code)} className={s.qrImg} />
          <b className={s.inviteCode}>{formatCode(invite.code)}</b>
          <p className={s.hint}>{t.inviteHowTo}</p>
          <button type="button" className={s.btn} onClick={shareInvite}>
            <Share2 aria-hidden />
            {t.shareInvite}
          </button>
          {msg && (
            <p className={s.note} role="status">
              {msg}
            </p>
          )}
        </div>
      ) : (
        <button type="button" className={s.btn} disabled={busy} onClick={makeInvite}>
          <UserPlus aria-hidden />
          {t.invite}
        </button>
      )}
      {error && <p className={s.errorText}>{error}</p>}

      <div className={cx(s.actions, s.mt)}>
        <button
          type="button"
          className={cx(s.btn, s.btnGhost, s.btnSm)}
          disabled={status === "syncing"}
          onClick={() => syncNow()}
        >
          <RefreshCw aria-hidden />
          {t.syncNow}
        </button>
        <button
          type="button"
          className={cx(s.btn, s.btnDanger, s.btnSm)}
          onClick={() => window.confirm(t.confirmLeave) && run(leaveHousehold)}
        >
          {t.leaveHousehold}
        </button>
      </div>
      <p className={cx(s.hint, s.mt)}>{t.deviceNote}</p>
    </div>
  );
}
