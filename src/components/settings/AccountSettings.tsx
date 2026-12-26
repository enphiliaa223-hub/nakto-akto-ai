import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { friendlyError } from "../../lib/errors";
import { Spinner } from "../ui/Loading";
import {
  Pill,
  SettingsNotice,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from "./SettingsUI";

function initials(value: string): string {
  return (
    value
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "AK"
  );
}

const MIN_PASSWORD_LENGTH = 12;

export function AccountSettings() {
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [globalBusy, setGlobalBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [verification, setVerification] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [verifyCurrentPassword, setVerifyCurrentPassword] = useState("");
  const [verifyCurrentAnswer, setVerifyCurrentAnswer] = useState("");
  const [verifyAnswer, setVerifyAnswer] = useState("");
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const displayName = auth.user?.displayName || "Owner";
  const verificationConfigured = Boolean(auth.user?.verificationConfigured);
  const createdAt = auth.user?.createdAt
    ? new Date(auth.user.createdAt).toLocaleString()
    : null;

  const copyUserId = async () => {
    if (!auth.user?.id) return;
    try {
      await navigator.clipboard.writeText(auth.user.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy", "Your browser blocked clipboard access.");
    }
  };

  const signOutCurrent = async () => {
    setSignOutBusy(true);
    try {
      await auth.signOut();
      navigate("/login", { replace: true });
    } catch (error) {
      toast.error("Could not sign out", friendlyError(error));
    } finally {
      setSignOutBusy(false);
    }
  };

  const signOutEverywhere = async () => {
    setGlobalBusy(true);
    try {
      await auth.signOutEverywhere();
      toast.success(
        "Signed out everywhere",
        "All AKTO sessions were revoked. Sign in with your password.",
      );
      navigate("/login", { replace: true });
    } catch (error) {
      toast.error("Could not sign out all sessions", friendlyError(error));
    } finally {
      setGlobalBusy(false);
    }
  };

  const handleSetVerification = async (event: FormEvent) => {
    event.preventDefault();
    setVerifyError(null);
    if (!verifyAnswer.trim()) {
      setVerifyError("Enter the birth date used as the verification answer.");
      return;
    }
    setVerifyBusy(true);
    try {
      await auth.setVerification(
        verifyCurrentPassword,
        verifyAnswer.trim(),
        verificationConfigured ? verifyCurrentAnswer.trim() : undefined,
      );
      toast.success(
        "Verification answer saved",
        "Password changes now require this answer.",
      );
      setVerifyCurrentPassword("");
      setVerifyCurrentAnswer("");
      setVerifyAnswer("");
    } catch (error) {
      setVerifyError(friendlyError(error));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handlePasswordChange = async (event: FormEvent) => {    event.preventDefault();
    setPasswordError(null);

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords do not match.");
      return;
    }
    if (!verification.trim()) {
      setPasswordError("Enter your verification answer (date of birth).");
      return;
    }

    setPasswordBusy(true);
    try {
      await auth.changePassword(currentPassword, newPassword, verification.trim());
      toast.success(
        "Password changed",
        "All sessions were signed out. Use your new password to sign in.",
      );
      navigate("/login", { replace: true });
    } catch (error) {
      setPasswordError(friendlyError(error));
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <SettingsStack>
      <SettingsSection
        title="Owner account"
        description="AKTO has exactly one authorized owner. Access is verified by the server on every protected request."
        icon={<UserRound size={15} />}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/[0.1] bg-gradient-to-br from-ink-600 to-ink-800 text-[13px] font-bold text-mist-100">
            {initials(displayName)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[14px] font-semibold text-mist-100">
                {displayName}
              </p>
              <Pill tone="success">
                <ShieldCheck size={10} />
                Verified owner
              </Pill>
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-mist-400">
              <KeyRound size={11} className="text-mist-500" />
              Password-only sign-in · no email required
            </p>
            {createdAt ? (
              <p className="mt-0.5 text-[10.5px] text-mist-600">
                Account created {createdAt}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-white/[0.06] bg-ink-950/40 px-3.5 py-3">
          <p className="text-[9px] font-semibold uppercase tracking-[0.11em] text-mist-600">
            Owner user ID
          </p>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-mist-300">
              {auth.user?.id ?? "Unavailable"}
            </code>
            <button
              type="button"
              className="icon-button h-7 w-7"
              onClick={() => void copyUserId()}
              aria-label="Copy owner user ID"
            >
              {copied ? (
                <Check size={13} className="text-emerald-400" />
              ) : (
                <Copy size={13} />
              )}
            </button>
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-mist-600">
            This must match the <code className="font-mono">OWNER_USER_ID</code> server
            environment variable. Changing it revokes access from every other account.
          </p>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Birth-date verification"
        description="A second check required before the owner password can be changed. Only a scrypt verifier is stored on the server."
        icon={<ShieldCheck size={15} />}
        action={
          <Pill tone={verificationConfigured ? "success" : "warning"}>
            {verificationConfigured ? "Active" : "Not set"}
          </Pill>
        }
      >
        <form onSubmit={handleSetVerification} className="space-y-4">
          {verifyError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-400/15 bg-red-500/[0.07] px-3 py-2.5 text-[12px] leading-relaxed text-red-300"
            >
              {verifyError}
            </div>
          ) : null}

          {!verificationConfigured ? (
            <SettingsNotice tone="warning" icon={<ShieldCheck size={15} />}>
              Set this before changing your password. Until it is active, the
              server refuses password changes so the birth-date gate cannot be
              skipped.
            </SettingsNotice>
          ) : null}

          <div>
            <label htmlFor="verify-current-password" className="label">
              Current password
            </label>
            <input
              id="verify-current-password"
              type={showPasswords ? "text" : "password"}
              className="field"
              autoComplete="current-password"
              value={verifyCurrentPassword}
              onChange={(event) => setVerifyCurrentPassword(event.target.value)}
              disabled={verifyBusy}
              required
            />
          </div>

          {verificationConfigured ? (
            <div>
              <label htmlFor="verify-current-answer" className="label">
                Current verification answer
              </label>
              <input
                id="verify-current-answer"
                type="text"
                className="field"
                inputMode="numeric"
                placeholder="DD/MM/YYYY"
                autoComplete="off"
                value={verifyCurrentAnswer}
                onChange={(event) => setVerifyCurrentAnswer(event.target.value)}
                disabled={verifyBusy}
                required
              />
            </div>
          ) : null}

          <div>
            <label htmlFor="verify-new-answer" className="label">
              {verificationConfigured ? "New verification answer" : "Verification answer"}
            </label>
            <input
              id="verify-new-answer"
              type="text"
              className="field"
              inputMode="numeric"
              placeholder="DD/MM/YYYY"
              autoComplete="off"
              value={verifyAnswer}
              onChange={(event) => setVerifyAnswer(event.target.value)}
              disabled={verifyBusy}
              required
            />
            <p className="mt-1 text-[10px] leading-relaxed text-mist-600">
              Enter the owner&apos;s date of birth. It is normalized (for example,
              31/12/2000 or 2000-12-31), hashed with scrypt, and never stored or
              logged in plain text.
            </p>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="btn-primary" disabled={verifyBusy}>
              {verifyBusy ? <Spinner size={13} /> : <ShieldCheck size={13} />}
              {verificationConfigured ? "Update verification" : "Activate verification"}
            </button>
          </div>
        </form>
      </SettingsSection>

      <SettingsSection
        title="Password"
        description="The AKTO server verifies your password with scrypt. Email reset links are not used."
        icon={<KeyRound size={15} />}
      >
        <form onSubmit={handlePasswordChange} className="space-y-4">
          {passwordError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-400/15 bg-red-500/[0.07] px-3 py-2.5 text-[12px] leading-relaxed text-red-300"
            >
              {passwordError}
            </div>
          ) : null}

          <div>
            <label htmlFor="current-password" className="label">
              Current password
            </label>
            <input
              id="current-password"
              type={showPasswords ? "text" : "password"}
              className="field"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              disabled={passwordBusy}
              required
            />
          </div>

          <div>
            <label htmlFor="verification-answer" className="label">
              Verification answer
            </label>
            <input
              id="verification-answer"
              type="text"
              className="field"
              inputMode="numeric"
              placeholder="DD/MM/YYYY"
              autoComplete="off"
              value={verification}
              onChange={(event) => setVerification(event.target.value)}
              disabled={passwordBusy}
              required
            />
            <p className="mt-1 text-[10px] leading-relaxed text-mist-600">
              The birth-date answer set in Settings → Birth-date verification.
              It is verified on the server and never stored in plain text.
              Wrong answers count toward the password-change rate limit.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="new-password" className="label">
                New password
              </label>
              <input
                id="new-password"
                type={showPasswords ? "text" : "password"}
                className="field"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={passwordBusy}
                required
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="label">
                Confirm new password
              </label>
              <input
                id="confirm-password"
                type={showPasswords ? "text" : "password"}
                className="field"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                disabled={passwordBusy}
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              className="inline-flex items-center gap-1.5 self-start text-[11px] font-medium text-mist-400 transition-colors hover:text-azure-300"
              onClick={() => setShowPasswords((current) => !current)}
            >
              {showPasswords ? <EyeOff size={13} /> : <Eye size={13} />}
              {showPasswords ? "Hide passwords" : "Show passwords"}
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={passwordBusy}
            >
              {passwordBusy ? <Spinner size={13} /> : <KeyRound size={13} />}
              Change password
            </button>
          </div>

          <p className="text-[10.5px] leading-relaxed text-mist-600">
            At least {MIN_PASSWORD_LENGTH} characters. Changing the password signs out
            every device, including this one.
          </p>
        </form>
      </SettingsSection>

      <SettingsSection
        title="Sessions"
        description="Sign out this browser or revoke every active AKTO session."
        icon={<MonitorSmartphone size={15} />}
      >
        <div className="divide-y divide-white/[0.055]">
          <SettingsRow
            title="This device"
            description="Ends the current browser session immediately."
          >
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void signOutCurrent()}
              disabled={signOutBusy}
            >
              {signOutBusy ? <Spinner size={13} /> : <LogOut size={13} />}
              Sign out
            </button>
          </SettingsRow>
          <SettingsRow
            title="All devices"
            description="Revokes every AKTO session and Supabase refresh token. Other devices will need the password."
          >
            <button
              type="button"
              className="btn-danger"
              onClick={() => void signOutEverywhere()}
              disabled={globalBusy}
            >
              {globalBusy ? <Spinner size={13} /> : <ShieldCheck size={13} />}
              Sign out everywhere
            </button>
          </SettingsRow>
        </div>
      </SettingsSection>

      <SettingsNotice
        tone="neutral"
        icon={<UserRound size={15} />}
        title="Administrative account"
      >
        There is no public sign-up and no self-service account deletion. Provision or
        reset the owner password with the provided operator scripts, then update the
        server environment. Deleting the auth user cascades to conversations, messages,
        preferences, and provider configurations.
      </SettingsNotice>
    </SettingsStack>
  );
}
