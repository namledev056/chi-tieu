"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { LogOut, RefreshCw, Share2, UserPlus, Users } from "lucide-react";
import {
  connectExisting,
  createHousehold,
  createInvite,
  hasLocalData,
  joinHousehold,
  leaveHousehold,
  memberName,
  sendCode,
  sharingConfigured,
  SharingError,
  signOut,
  syncNow,
  useSharing,
  verifyCode,
  type JoinMode,
} from "./sharing";
import { useI18n, useT, type Dict } from "./i18n";
import { cx } from "./ui";
import s from "./finance.module.css";

const errorText = (t: Dict, err: unknown) => {
  const code = err instanceof SharingError ? err.code : "unknown";
  return code === "invalidInvite"
    ? t.errInvalidInvite
    : code === "invalidCode"
      ? t.errInvalidCode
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
  else if (!sharing.userId) body = <SignIn />;
  else if (!sharing.household) body = <NoHousehold />;
  else body = <Household />;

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

function SignIn() {
  const t = useT();
  const { inviteFromLink } = useSharing();
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const { busy, error, run } = useAction();

  if (!sentTo)
    return (
      <form
        className={s.payeeForm}
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await sendCode(email);
            setSentTo(email.trim());
          });
        }}
      >
        <p className={s.note}>{inviteFromLink ? t.inviteWaiting : t.sharingIntro}</p>
        <label className={s.field}>
          <span>{t.email}</span>
          <input
            className={s.input}
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        {error && <p className={s.errorText}>{error}</p>}
        <button type="submit" className={s.btn} disabled={busy || !email.includes("@")}>
          {busy ? t.sending : t.sendCode}
        </button>
      </form>
    );

  return (
    <form
      className={s.payeeForm}
      onSubmit={(e) => {
        e.preventDefault();
        run(() => verifyCode(sentTo, code));
      }}
    >
      <p className={s.note} role="status">
        {t.codeSent(sentTo)}
      </p>
      <label className={s.field}>
        <span>{t.loginCode}</span>
        <input
          className={s.input}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          maxLength={10}
          autoFocus
          required
        />
      </label>
      {error && <p className={s.errorText}>{error}</p>}
      <div className={s.actions}>
        <button type="button" className={cx(s.btn, s.btnGhost, s.btnSm)} onClick={() => setSentTo("")}>
          {t.changeEmail}
        </button>
        <button type="submit" className={cx(s.btn, s.btnSm)} disabled={busy || code.length < 6}>
          {t.signIn}
        </button>
      </div>
    </form>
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

function NoHousehold() {
  const t = useT();
  const { email, existingHousehold, inviteFromLink } = useSharing();
  const [code, setCode] = useState(inviteFromLink ?? "");
  const [mode, setMode] = useState<JoinMode>("merge");
  const [localData, setLocalData] = useState(false);
  const { busy, error, run } = useAction();

  useEffect(() => {
    hasLocalData().then(setLocalData);
  }, []);

  const confirmReplace = () => mode !== "replace" || !localData || window.confirm(t.joinReplaceHint);

  return (
    <div className={s.payeeForm}>
      <p className={s.note}>{t.signedInAs(email ?? "")}</p>

      {existingHousehold ? (
        <>
          <p className={s.note}>{t.existingHousehold}</p>
          {localData && <JoinModePicker mode={mode} setMode={setMode} />}
          <button
            type="button"
            className={s.btn}
            disabled={busy}
            onClick={() => confirmReplace() && run(() => connectExisting(localData ? mode : "replace"))}
          >
            <RefreshCw aria-hidden />
            {t.connectDevice}
          </button>
        </>
      ) : (
        <>
          {!inviteFromLink && (
            <>
              <p className={s.hint}>{t.createHint}</p>
              <button type="button" className={s.btn} disabled={busy} onClick={() => run(createHousehold)}>
                <Users aria-hidden />
                {t.createHousehold}
              </button>
            </>
          )}
          <form
            className={s.payeeForm}
            onSubmit={(e) => {
              e.preventDefault();
              if (confirmReplace()) run(() => joinHousehold(code, localData ? mode : "replace"));
            }}
          >
            <label className={cx(s.field, !inviteFromLink && s.mt)}>
              <span>{inviteFromLink ? t.inviteCode : t.haveInvite}</span>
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
            {localData && <JoinModePicker mode={mode} setMode={setMode} />}
            <button
              type="submit"
              className={cx(s.btn, !inviteFromLink && s.btnGhost)}
              disabled={busy || code.replace(/-/g, "").length < 8}
            >
              {t.join}
            </button>
          </form>
        </>
      )}
      {error && <p className={s.errorText}>{error}</p>}
      <SignOutButton />
    </div>
  );
}

function SignOutButton() {
  const t = useT();
  return (
    <button
      type="button"
      className={cx(s.btn, s.btnGhost, s.btnSm, s.mt)}
      onClick={() => window.confirm(t.confirmSignOut) && signOut()}
    >
      <LogOut aria-hidden />
      {t.signOut}
    </button>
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
            <span className={s.muted}>{m.userId === userId ? `${m.email} · ${t.you}` : m.email}</span>
          </li>
        ))}
      </ul>
      <p className={status === "error" ? s.errorText : s.hint} role="status" data-testid="sync-status">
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
      <SignOutButton />
    </div>
  );
}
