import "server-only";
import nodemailer from "nodemailer";
import { appName } from "@/lib/site";

/**
 * Emails go out through a Gmail account (GMAIL_USER and a Google "app password"). Without them,
 * development prints the email in the terminal, so everything can still be tried.
 */
async function sendEmail(email: { to: string; subject: string; lines: string[]; code?: string }) {
  const user = process.env.GMAIL_USER;
  // Google shows app passwords in groups of four; the spaces aren't part of them.
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  const text = [...(email.code ? [email.code] : []), ...email.lines].join("\n\n");

  if (!user || !pass) {
    if (process.env.NODE_ENV === "development") {
      console.log(`\n[email] Gmail isn't set up, so this was not sent.\nTo: ${email.to}\n${text}\n`);
      return;
    }
    throw new Error("Email isn't set up: GMAIL_USER and GMAIL_APP_PASSWORD are missing.");
  }

  // Inline styles and fixed colors: email apps don't load stylesheets. Nothing here comes from
  // the person, so there is nothing to escape.
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f7f8fa;color:#1d222b;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.6">
    <div style="max-width:440px;margin:0 auto;padding:32px;background:#ffffff;border:1px solid #e3e6eb;border-radius:12px">
      <p style="margin:0 0 20px;font-weight:600;font-size:18px">${appName}</p>
      ${email.code ? `<p style="margin:0 0 20px;font-size:32px;font-weight:600;letter-spacing:6px">${email.code}</p>` : ""}
      ${email.lines.map((line) => `<p style="margin:0 0 12px">${line}</p>`).join("\n      ")}
    </div>
  </body>
</html>`;
  const transport = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  await transport.sendMail({ from: { name: appName, address: user }, to: email.to, subject: email.subject, text, html });
}

export const sendCodeEmail = (to: string, code: string) =>
  sendEmail({
    to,
    code,
    subject: `${code} is your ${appName} code`,
    lines: ["Type this code to finish making your account. It works for 15 minutes.", "If this wasn't you, ignore this email."],
  });

export const sendAccountExistsEmail = (to: string) =>
  sendEmail({
    to,
    subject: `You already have an account on ${appName}`,
    lines: [
      `Someone tried to make an account on ${appName} with this email, but you already have one. Sign in instead, or use your recovery key if you forgot your password.`,
      "If this wasn't you, ignore this email. Nothing changed.",
    ],
  });
