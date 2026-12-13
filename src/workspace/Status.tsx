import { useEffect, useState } from "react";

type Props = { message: string; messageId: number; error: boolean; busy: boolean; saved?: string };

// Preserve the document title even while a command confirms its result.
// Import problems and write failures also have persistent, actionable notices.
export function Status({ messageId, message, error, busy, saved }: Props) {
  const [expired, setExpired] = useState<number>();
  const [saving, setSaving] = useState(false);
  // Local saves usually finish in a fraction of a second. Suppress flicker
  // while navigating, but report slow saves and all failures.
  useEffect(() => {
    if (saved !== "正在保存会话…") {
      setSaving(false);
      return;
    }
    const timer = window.setTimeout(() => setSaving(true), 350);
    return () => window.clearTimeout(timer);
  }, [saved]);
  useEffect(() => {
    if (!message || busy || error) return;
    const timer = window.setTimeout(() => setExpired(messageId), 3200);
    return () => window.clearTimeout(timer);
  }, [message, messageId, busy, error]);
  const text =
    message && (messageId !== expired || error || busy)
      ? message
      : saved === "自动保存失败" || (saved === "正在保存会话…" && saving)
        ? saved
        : "";
  return (
    <div
      className={`status-bar${error ? " error" : ""}`}
      title={[message, saved].filter(Boolean).join("\n")}
      role={error ? "alert" : "status"}
    >
      {text}
    </div>
  );
}
