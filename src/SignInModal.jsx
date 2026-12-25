import { useState } from "react";

// Sign-in for the tools. The email carries a six-digit code, so this box has somewhere to type it.
// Same steps and wording as the sign-in form in management-ignition-app.
// The four tools hold identical copies of this file: change one, change all.
export default function SignInModal({ toolName, supabase, theme, onClose }) {
  const { COLORS, FONT, SHADOW, danger } = theme;
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState("idle"); // idle | sending | sent | checking
  const [error, setError] = useState("");

  const send = async (e) => {
    e.preventDefault();
    if (!email.trim()) { setError("Please enter your email."); return; }
    setState("sending");
    setError("");
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    if (sendError) { setError(sendError.message); setState("idle"); return; }
    setCode("");
    setState("sent");
  };

  const verify = async (e) => {
    e.preventDefault();
    const token = code.replace(/\D/g, "");
    if (token.length !== 6) { setError("Enter the six-digit code from the email."); return; }
    setState("checking");
    setError("");
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    if (verifyError) {
      console.error("verifyOtp failed:", verifyError.message);
      setError("That code did not work. Codes work once and expire after an hour. Send a new one.");
      setState("sent");
      return;
    }
    // App.jsx hears the new session through onAuthStateChange and checks the subscription.
    onClose();
  };

  const startAgain = () => { setState("idle"); setCode(""); setError(""); };

  const codeStage = state === "sent" || state === "checking";
  const busy = state === "sending" || state === "checking";
  const text = { fontSize: 14, color: COLORS.muted, margin: 0, fontFamily: FONT.sans, lineHeight: 1.6 };
  const input = { width: "100%", minHeight: 44, padding: "10px 16px", border: `1px solid ${COLORS.border}`, borderRadius: 10, fontSize: 16, color: COLORS.text, boxSizing: "border-box", fontFamily: FONT.sans, marginBottom: 12 };
  const label = { display: "block", fontSize: 13, fontWeight: 600, color: COLORS.navy, fontFamily: FONT.sans, marginBottom: 6 };
  const main = { width: "100%", minHeight: 44, padding: "0 24px", background: COLORS.navy, color: "#fff", border: "none", borderRadius: 10, fontSize: 15, fontWeight: 600, cursor: busy ? "not-allowed" : "pointer", fontFamily: FONT.sans, marginBottom: 10 };
  const quiet = { width: "100%", minHeight: 32, background: "none", border: "none", color: COLORS.muted, fontSize: 13, cursor: "pointer", padding: 4, fontFamily: FONT.sans };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(27,42,74,0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 20 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="signin-title" style={{ background: COLORS.white, borderRadius: 22, boxShadow: SHADOW, padding: "40px 36px", maxWidth: 420, width: "100%", boxSizing: "border-box" }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <h2 id="signin-title" style={{ fontSize: 20, fontWeight: 700, color: COLORS.navy, margin: "0 0 8px", fontFamily: FONT.sans }}>
            {codeStage ? "Check your email" : `Sign in to ${toolName}`}
          </h2>
          <p style={text}>
            {codeStage
              ? <>We have emailed a six-digit code to <strong style={{ overflowWrap: "anywhere" }}>{email.trim()}</strong>. If it is not in your inbox, check junk.</>
              : "We email you a code, so there is no password to remember."}
          </p>
        </div>
        {codeStage ? (
          <form onSubmit={verify} noValidate>
            <label htmlFor="signin-code" style={label}>Six-digit code</label>
            <input id="signin-code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={8} autoFocus
              value={code} onChange={e => setCode(e.target.value)} placeholder="123456"
              style={{ ...input, fontSize: 20, letterSpacing: "0.3em" }} />
            {error && <p role="alert" style={{ ...text, fontSize: 13, color: danger, margin: "0 0 10px" }}>{error}</p>}
            <button type="submit" disabled={busy} style={main}>{state === "checking" ? "Checking" : "Sign in"}</button>
            <button type="button" onClick={startAgain} disabled={busy} style={quiet}>Use a different email or send a new code</button>
          </form>
        ) : (
          <form onSubmit={send} noValidate>
            <label htmlFor="signin-email" style={label}>Work email</label>
            <input id="signin-email" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@company.com" style={input} />
            {error && <p role="alert" style={{ ...text, fontSize: 13, color: danger, margin: "0 0 10px" }}>{error}</p>}
            <button type="submit" disabled={busy} style={main}>{state === "sending" ? "Sending" : "Email me a code"}</button>
          </form>
        )}
        <button type="button" onClick={onClose} style={quiet}>Cancel</button>
      </div>
    </div>
  );
}
